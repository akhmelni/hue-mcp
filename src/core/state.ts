// A snapshot of everything on the bridge, plus helpers to name and find things in it.

import type { HueBridge } from './bridge.ts'
import { readSensorRules } from './rules.ts'

export interface Resource {
  id: string
  type: string
  metadata?: { name?: string; [key: string]: any }
  [key: string]: any
}

export type State = Resource[]

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** The "Hue Accessories" script: one instance per switch or sensor holds what it does. */
export const ACCESSORY_SCRIPT = '67d9395b-4403-42cc-b5f0-740b699d67c6'

/**
 * The bridge reports a smart scene's sunset slots with a placeholder midnight time, but rejects any
 * write that sends it back, so it's dropped both when reading and when writing.
 */
export function withoutSunsetTimes(weekTimeslots: any): any {
  if (!Array.isArray(weekTimeslots)) return weekTimeslots
  return weekTimeslots.map((week) => ({
    ...week,
    timeslots: (week.timeslots ?? []).map((slot: any) => {
      if (slot?.start_time?.kind !== 'sunset') return slot
      const { time: _placeholder, ...start_time } = slot.start_time
      return { ...slot, start_time }
    })
  }))
}

/** Reads the whole bridge. Sensor rules and light levels appear as `sensor_rule` and `light_levels` resources. */
export async function readState(bridge: HueBridge): Promise<State> {
  const resources: State = (await bridge.clip('GET', 'resource')).map((r) =>
    r.type === 'smart_scene' ? { ...r, week_timeslots: withoutSunsetTimes(r.week_timeslots) } : r
  )
  return [...resources, ...(await readSensorRules(bridge, resources))]
}

export const indexById = (state: State): Map<string, Resource> => new Map(state.map((r) => [r.id, r]))

export function nameOf(r: Resource | undefined, byId: Map<string, Resource>): string {
  if (!r) return '?'
  if (r.type === 'bridge_home') return 'All lights'
  if (r.metadata?.name) return r.metadata.name
  const owner = r.owner && byId.get(r.owner.rid)
  if (owner?.type === 'bridge_home') return 'All lights'
  return owner?.metadata?.name ?? r.type
}

export function labelOf(r: Resource, byId: Map<string, Resource>): string {
  const group = r.group && byId.get(r.group.rid)
  return `${r.type} "${nameOf(r, byId)}"${group ? ` in ${nameOf(group, byId)}` : ''}`
}

/** Finds "type/uuid" or "type/Name" (any case). An ambiguous name throws with the candidates listed. */
export function resolveTarget(spec: string, state: State): Resource {
  const slash = spec.indexOf('/')
  if (slash < 1) throw new Error(`Expected "<type>/<id or name>", got "${spec}"`)
  const type = spec.slice(0, slash)
  const key = spec.slice(slash + 1)
  const byId = indexById(state)
  const exact = byId.get(key)
  if (exact?.type === type) return exact
  const matches = state.filter((r) => r.type === type && nameOf(r, byId).toLowerCase() === key.toLowerCase())
  if (matches.length === 1) return matches[0]
  if (!matches.length) {
    const names = [...new Set(state.filter((r) => r.type === type).map((r) => nameOf(r, byId)))]
    throw new Error(`No ${type} "${key}".${names.length ? ` There is: ${names.slice(0, 40).join(', ')}` : ` The bridge has no ${type} resources.`}`)
  }
  throw new Error(`"${key}" matches several; use an id:\n${matches.map((m) => `  ${type}/${m.id}  ${labelOf(m, byId)}`).join('\n')}`)
}

/** Ids of the lights in a room, zone or the whole home. Rooms hold devices, zones hold lights. */
export function lightsInGroup(group: Resource | undefined, byId: Map<string, Resource>): string[] {
  const lights = new Set<string>()
  const visit = (g?: Resource): void => {
    for (const child of g?.children ?? []) {
      const target = byId.get(child.rid)
      if (!target) continue
      if (child.rtype === 'light') lights.add(target.id)
      else if (child.rtype === 'room' || child.rtype === 'zone') visit(target)
      else if (child.rtype === 'device') for (const s of target.services ?? []) if (s.rtype === 'light') lights.add(s.rid)
    }
  }
  visit(group)
  return [...lights]
}

/** Today's sunset in minutes since midnight, if the bridge knows where it is. */
function sunsetMinutes(state: State): number | undefined {
  const at: string | undefined = state.find((r) => r.type === 'geolocation')?.sun_today?.sunset_time
  if (!at) return undefined
  const [h, m] = at.split(':').map(Number)
  return h * 60 + m
}

/** The scene a smart scene shows at this time of day, or undefined if that can't be worked out. */
export function currentSlotScene(smart: Resource, state: State, now = new Date()): Resource | undefined {
  const day = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][now.getDay()]
  const week = (smart.week_timeslots ?? []).find((w: any) => w.recurrence?.includes(day))
  const minutes = now.getHours() * 60 + now.getMinutes()
  const slots: { at: number; rid: string }[] = []
  for (const t of week?.timeslots ?? []) {
    const at = t.start_time?.kind === 'time' ? t.start_time.time.hour * 60 + t.start_time.time.minute : t.start_time?.kind === 'sunset' ? sunsetMinutes(state) : undefined
    if (at === undefined) return undefined
    slots.push({ at, rid: t.target.rid })
  }
  slots.sort((a, b) => a.at - b.at)
  const slot = [...slots].reverse().find((t) => t.at <= minutes) ?? slots[slots.length - 1]
  return slot && state.find((r) => r.id === slot.rid)
}
