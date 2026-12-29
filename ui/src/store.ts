import { useSyncExternalStore } from 'react'
import type { HueEvent, Resource } from './types'

export type StreamStatus = 'connecting' | 'connected' | 'disconnected'

export interface Toast {
  id: number
  message: string
}

interface Snapshot {
  resources: Map<string, Resource>
  loaded: boolean
  loadError: string | null
  stream: StreamStatus
  toasts: Toast[]
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * Fields the bridge always sends whole. Merging them would keep keys that were removed
 * (e.g. a button's old action next to its new one), so they replace the cached value.
 */
const REPLACED_WHOLE = new Set(['configuration', 'state'])

/** Merges a partial resource (as sent in update events) into a copy of the current one. */
function merge<T extends Record<string, any>>(base: T, patch: Record<string, any>, depth = 0): T {
  const out: Record<string, any> = { ...base }
  for (const [key, value] of Object.entries(patch)) {
    const replace = depth === 0 && REPLACED_WHOLE.has(key)
    out[key] = !replace && isPlainObject(value) && isPlainObject(out[key]) ? merge(out[key], value, depth + 1) : value
  }
  return out as T
}

/** Minimum gap between commands to one target; Hue asks for ~10/s per light, ~1/s per group. */
const SEND_INTERVAL: Record<string, number> = { light: 100, grouped_light: 400 }

class HueStore {
  private snapshot: Snapshot = {
    resources: new Map(),
    loaded: false,
    loadError: null,
    stream: 'connecting',
    toasts: []
  }
  private listeners = new Set<() => void>()
  private pending = new Map<string, { body: Record<string, any>; timer: number }>()
  private lastSent = new Map<string, number>()
  private toastId = 0
  private started = false

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): Snapshot => this.snapshot

  private set(next: Partial<Snapshot>): void {
    this.snapshot = { ...this.snapshot, ...next }
    this.listeners.forEach((l) => l())
  }

  start(): void {
    if (this.started) return
    this.started = true
    window.hue.onEvents((events) => this.applyEvents(events))
    window.hue.onStream((status) => {
      this.set({ stream: status })
      // Events may have been missed while disconnected; resync everything.
      if (status === 'connected') void this.load()
    })
    // A reloaded window missed earlier status changes, so ask for the current one.
    void window.hue.status().then(({ stream }) => stream && this.set({ stream }))
    // Belt and braces: coming back to the window resyncs too, in case a change slipped past the stream.
    let lastFocusLoad = 0
    window.addEventListener('focus', () => {
      if (Date.now() - lastFocusLoad < 10_000) return
      lastFocusLoad = Date.now()
      void this.load()
    })
    void this.load()
  }

  async load(): Promise<void> {
    try {
      const data = await window.hue.getAll()
      this.set({ resources: new Map(data.map((r) => [r.id, r])), loaded: true, loadError: null })
    } catch (err) {
      this.set({ loadError: (err as Error).message })
    }
  }

  private applyEvents(events: HueEvent[]): void {
    const next = new Map(this.snapshot.resources)
    for (const event of events) {
      for (const item of event.data ?? []) {
        if (event.type === 'add') next.set(item.id, item)
        else if (event.type === 'delete') next.delete(item.id)
        else if (event.type === 'update') {
          const current = next.get(item.id)
          if (current) next.set(item.id, merge(current, item))
        }
      }
    }
    this.set({ resources: next })
  }

  /** Applies a change locally before the bridge confirms it, so the UI responds instantly. */
  private patch(id: string, partial: Record<string, any>): void {
    const current = this.snapshot.resources.get(id)
    if (!current) return
    const next = new Map(this.snapshot.resources)
    next.set(id, merge(current, partial))
    this.set({ resources: next })
  }

  /**
   * Sends a state change to a light or group. Rapid calls (e.g. dragging a slider) are
   * coalesced so the bridge sees at most one command per interval, carrying the latest values.
   */
  control(type: 'light' | 'grouped_light', id: string, body: Record<string, any>): void {
    const optimistic = { ...body }
    if (body.color) optimistic.color_temperature = { mirek_valid: false }
    if (body.color_temperature) optimistic.color_temperature = { ...body.color_temperature, mirek_valid: true }
    if (type === 'light') this.patch(id, optimistic)
    else this.patch(id, { on: body.on, dimming: body.dimming })

    const key = `${type}/${id}`
    const queued = this.pending.get(key)
    if (queued) {
      queued.body = merge(queued.body, body)
      return
    }
    const interval = SEND_INTERVAL[type] ?? 200
    const wait = Math.max(0, (this.lastSent.get(key) ?? 0) + interval - Date.now())
    const timer = window.setTimeout(() => {
      const entry = this.pending.get(key)!
      this.pending.delete(key)
      this.lastSent.set(key, Date.now())
      window.hue.send('PUT', type, id, entry.body).catch((err) => this.toast(err.message))
    }, wait)
    this.pending.set(key, { body, timer })
  }

  /** One-off request (scenes, automations). Errors become a toast and are rethrown. */
  async send(method: 'PUT' | 'POST' | 'DELETE', type: string, id: string | null, body?: unknown) {
    try {
      return await window.hue.send(method, type, id, body)
    } catch (err) {
      this.toast((err as Error).message)
      throw err
    }
  }

  toast(message: string): void {
    const id = ++this.toastId
    this.set({ toasts: [...this.snapshot.toasts, { id, message }] })
    window.setTimeout(() => this.set({ toasts: this.snapshot.toasts.filter((t) => t.id !== id) }), 6000)
  }
}

export const store = new HueStore()

// Live connection state can't be hot-swapped; reload the page when this module changes in dev.
if (import.meta.hot) import.meta.hot.accept(() => window.location.reload())

export function useHue(): Snapshot {
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}

// ---- lookups over the resource map ----

export const nameOf = (r?: Resource): string => r?.metadata?.name ?? 'Unnamed'

export function byType(resources: Map<string, Resource>, type: string): Resource[] {
  return [...resources.values()]
    .filter((r) => r.type === type)
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b)))
}

/** The bridge's built-in "everything" group has no name of its own. */
export const groupName = (group?: Resource): string => (group?.type === 'bridge_home' ? 'All lights' : nameOf(group))

/**
 * Light resources in a group: rooms hold devices, zones hold lights, and the
 * bridge home holds rooms (plus loose devices).
 */
export function lightsIn(group: Resource, resources: Map<string, Resource>): Resource[] {
  const lights = new Map<string, Resource>()
  const visit = (g: Resource): void => {
    for (const child of g.children ?? []) {
      const target = resources.get(child.rid)
      if (!target) continue
      if (child.rtype === 'light') lights.set(target.id, target)
      else if (child.rtype === 'room' || child.rtype === 'zone') visit(target)
      else if (child.rtype === 'device') {
        for (const svc of target.services ?? []) {
          const light = svc.rtype === 'light' ? resources.get(svc.rid) : undefined
          if (light) lights.set(light.id, light)
        }
      }
    }
  }
  visit(group)
  return [...lights.values()].sort((a, b) => nameOf(a).localeCompare(nameOf(b)))
}

export function groupedLightOf(group: Resource, resources: Map<string, Resource>): Resource | undefined {
  const svc = (group.services ?? []).find((s: { rtype: string }) => s.rtype === 'grouped_light')
  return svc ? resources.get(svc.rid) : undefined
}

export function scenesFor(groupId: string, resources: Map<string, Resource>, type = 'scene'): Resource[] {
  return byType(resources, type).filter((s) => s.group?.rid === groupId)
}

/** False when the bridge has lost contact with the light's device over Zigbee. */
export function isReachable(light: Resource, resources: Map<string, Resource>): boolean {
  const device = light.owner && resources.get(light.owner.rid)
  const svc = device?.services?.find((s: { rtype: string }) => s.rtype === 'zigbee_connectivity')
  const status = svc && resources.get(svc.rid)?.status
  return !status || status === 'connected'
}
