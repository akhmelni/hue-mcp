// Every change goes through here: plan it (from → to, nothing touched), then apply that same plan.

import fs from 'node:fs'
import path from 'node:path'
import type { HueBridge } from './bridge.ts'
import { BACKUP_DIR, writePrivate } from './config.ts'
import { diff } from './diff.ts'
import { deleteSensorRule, kelvinToMirek, prepareLightLevels, prepareSensorRule, setSensorRuleEnabled, type SensorRuleInput } from './rules.ts'
import { ACCESSORY_SCRIPT, currentSlotScene, indexById, labelOf, lightsInGroup, nameOf, readState, resolveTarget, withoutSunsetTimes, type Resource, type State } from './state.ts'

export type Operation =
  | { action: 'update'; target: string; body: Record<string, any> }
  | { action: 'create'; type: string; body: Record<string, any> }
  | { action: 'delete'; target: string; force?: boolean }
  | { action: 'sensor_rule'; rule: SensorRuleInput }
  | { action: 'light_levels'; levels: { sensor?: string; dark_below: number; bright_from: number } }

export interface Plan {
  id: string
  operations: Operation[]
  lines: string[]
  notes: string[]
  createdAt: number
}

export interface Outcome {
  lines: string[]
  backups: string[]
}

const CREATABLE = new Set(['scene', 'smart_scene', 'behavior_instance', 'room', 'zone'])
const UPDATABLE = new Set([...CREATABLE, 'light', 'grouped_light', 'device', 'motion', 'light_level', 'temperature'])
const DELETABLE = new Set([...CREATABLE, 'sensor_rule'])
const SETTLE_MS = 1500

// ---------- request bodies ----------

/** Hue's published sRGB → xy conversion. */
export function hexToXy(hex: string): { x: number; y: number } {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) throw new Error(`Expected a hex color like #ff00aa, got "${hex}"`)
  const n = parseInt(m[1], 16)
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92
  })
  const X = r * 0.664511 + g * 0.154324 + b * 0.162028
  const Y = r * 0.283881 + g * 0.668433 + b * 0.047685
  const Z = r * 0.000088 + g * 0.07231 + b * 0.986039
  const s = X + Y + Z || 1
  return { x: +(X / s).toFixed(4), y: +(Y / s).toFixed(4) }
}

/** Accepts the short forms on: true, brightness, kelvin and hex alongside the bridge's own fields. */
function lightBody(body: Record<string, any>): Record<string, any> {
  const { brightness, kelvin, hex, ...out } = body
  if (typeof out.on === 'boolean') out.on = { on: out.on }
  if (brightness !== undefined) out.dimming = { brightness }
  if (kelvin !== undefined) out.color_temperature = { mirek: kelvinToMirek(kelvin) }
  if (hex !== undefined) out.color = { xy: hexToXy(hex) }
  return out
}

function normalizeBody(type: string, body: Record<string, any>, current?: Resource): Record<string, any> {
  if (type === 'light' || type === 'grouped_light') return lightBody(body)
  if (type === 'scene' && Array.isArray(body.actions)) {
    return { ...body, actions: body.actions.map((a: any) => ({ ...a, action: lightBody(a.action ?? {}) })) }
  }
  if (type === 'smart_scene') {
    const { recall: _recall, ...fields } = body
    // Any edit makes the bridge re-check the stored slots, including its own sunset placeholder, so send clean ones.
    const slots = body.week_timeslots ?? (Object.keys(fields).length ? current?.week_timeslots : undefined)
    return slots ? { ...body, week_timeslots: withoutSunsetTimes(slots) } : body
  }
  return body
}

/** Merges a PUT body into a resource the way the bridge applies it. */
function applyBody(resource: Resource, body: Record<string, any>): Resource {
  const merge = (target: any, patch: any, depth: number): any => {
    const out = { ...target }
    for (const [k, v] of Object.entries<any>(patch)) {
      // Commands, not state: they don't stay on the resource.
      if (depth === 0 && (k === 'recall' || k === 'dynamics')) continue
      const whole = depth === 0 && k === 'configuration'
      const nested = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object'
      out[k] = !whole && nested ? merge(out[k], v, depth + 1) : structuredClone(v)
    }
    return out
  }
  return merge(resource, body, 0)
}

// ---------- predicting ----------

type Created = Map<number, string>

interface Step {
  run: (bridge: HueBridge, created: Created) => Promise<void>
  backup?: Resource
}

/** Swaps "$created:1" for the id that operation 1 got, so later operations can point at new resources. */
function fillCreated<T>(value: T, created: Created): T {
  return JSON.parse(JSON.stringify(value).replace(/\$created:(\d+)/g, (_, n) => {
    const id = created.get(Number(n))
    if (!id) throw new Error(`$created:${n} doesn't refer to an earlier create operation`)
    return id
  }))
}

function predictUpdate(state: State, target: Resource, body: Record<string, any>, notes: string[]): State {
  const byId = indexById(state)
  const next = new Map(byId)
  next.set(target.id, applyBody(target, body))
  const recall = (scene: Resource): void => {
    for (const { target: t, action } of scene.actions ?? []) {
      const light = next.get(t.rid)
      if (light) next.set(light.id, applyBody(light, action))
    }
  }
  if (target.type === 'scene' && body.recall) recall(target)
  if (target.type === 'smart_scene') {
    if (body.recall?.action === 'activate') {
      const scene = currentSlotScene(target, state)
      next.set(target.id, { ...next.get(target.id)!, state: 'active' })
      if (scene) recall(scene)
      notes.push(scene ? `"${nameOf(scene, byId)}" is the scene for this time of day. The smart scene keeps changing it on its schedule.` : 'Which scene it starts with depends on its schedule.')
    } else if (body.recall?.action === 'deactivate') next.set(target.id, { ...next.get(target.id)!, state: 'inactive' })
    else if (target.state === 'active') notes.push('This smart scene is running, so the bridge applies its current scene again after the edit.')
  }
  if (target.type === 'grouped_light') {
    const change: Record<string, any> = {}
    for (const k of ['on', 'dimming', 'color', 'color_temperature']) if (body[k]) change[k] = body[k]
    for (const id of lightsInGroup(byId.get(target.owner?.rid), byId)) next.set(id, applyBody(next.get(id)!, change))
    if (body.dimming) notes.push('Group brightness is approximate: the bridge keeps the lights\' levels relative to each other.')
  }
  if (target.type === 'behavior_instance' && body.configuration) notes.push('This replaces the automation\'s whole configuration.')
  for (const smart of state.filter((r) => r.type === 'smart_scene' && r.state === 'active' && r.id !== target.id)) {
    const lights = lightsInGroup(byId.get(smart.group?.rid), byId)
    if (lights.length && lights.some((id) => byId.get(id)?.on?.on) && lights.every((id) => next.get(id)?.on?.on === false)) {
      notes.push(`Turning these lights off also stops the smart scene "${nameOf(smart, byId)}". It won't resume when they come back on.`)
    }
  }
  return [...next.values()]
}

/** What stops working if this resource goes away. */
function usersOf(target: Resource, state: State): string[] {
  const byId = indexById(state)
  return state
    .filter((r) => r.id !== target.id && ((r.type === 'behavior_instance' && JSON.stringify(r.configuration ?? {}).includes(target.id)) || (r.type === 'smart_scene' && JSON.stringify(r.week_timeslots ?? []).includes(target.id))))
    .map((r) => labelOf(r, byId))
}

/** Works out the state after all operations, and the requests that get there. Touches nothing. */
function prepare(operations: Operation[], start: State): { after: State; notes: string[]; steps: Step[] } {
  let state = start
  const notes: string[] = []
  const steps: Step[] = []
  const placeholders: Created = new Map()
  operations.forEach((op, index) => {
    const number = index + 1
    switch (op.action) {
      case 'update': {
        const { target: spec, body: given } = fillCreated(op, placeholders)
        let target = resolveTarget(spec, state)
        if (target.type === 'sensor_rule') {
          if (typeof given.enabled !== 'boolean' || Object.keys(given).length > 1) throw new Error('Only "enabled" can be updated on a sensor rule. To change it, define a rule with the same name.')
          const rule = target
          state = state.map((r) => (r.id === rule.id ? { ...r, enabled: given.enabled } : r))
          steps.push({ run: (bridge) => setSensorRuleEnabled(bridge, rule, given.enabled) })
          return
        }
        // "room/Kitchen" with light settings means the lights in it.
        if (['room', 'zone', 'bridge_home'].includes(target.type) && !given.metadata && !given.children) {
          const rid = target.services?.find((s: any) => s.rtype === 'grouped_light')?.rid
          const lights = state.find((r) => r.id === rid)
          if (!lights) throw new Error(`${spec} has no lights to control`)
          target = lights
        }
        if (!UPDATABLE.has(target.type)) throw new Error(`Updating a ${target.type} isn't supported`)
        const { id, type } = target
        const body = normalizeBody(type, op.body, target)
        state = predictUpdate(state, target, normalizeBody(type, given, target), notes)
        const momentary = type === 'light' || type === 'grouped_light' || Object.keys(body).every((k) => k === 'recall')
        steps.push({
          backup: momentary ? undefined : start.find((r) => r.id === id),
          run: async (bridge, created) => {
            const realId = [...placeholders].find(([, p]) => p === id)?.[0]
            await bridge.clip('PUT', `resource/${type}/${realId ? created.get(realId) : id}`, fillCreated(body, created))
          }
        })
        return
      }
      case 'create': {
        if (!CREATABLE.has(op.type)) throw new Error(`Creating a ${op.type} isn't supported`)
        const body = normalizeBody(op.type, op.body)
        const device = body.configuration?.device?.rid
        if (op.type === 'behavior_instance' && (device || body.script_id === ACCESSORY_SCRIPT)) {
          const existing = state.find((r) => r.type === 'behavior_instance' && r.configuration?.device?.rid === device)
          if (existing) throw new Error(`That switch or sensor already has a configuration (behavior_instance/${existing.id}). A second one would silently replace it. Update the existing one instead.`)
        }
        const placeholder = `(new ${number})`
        state = [...state, { id: placeholder, type: op.type, ...fillCreated(body, placeholders) }]
        placeholders.set(number, placeholder)
        if (op.type === 'smart_scene') notes.push('A new smart scene starts running as soon as it is created.')
        steps.push({
          run: async (bridge, created) => {
            const [made] = await bridge.clip('POST', `resource/${op.type}`, { type: op.type, ...fillCreated(body, created) })
            created.set(number, made.rid)
          }
        })
        return
      }
      case 'delete': {
        const target = resolveTarget(op.target, state)
        if (!DELETABLE.has(target.type)) throw new Error(`Deleting a ${target.type} isn't supported`)
        const users = usersOf(target, state)
        if (users.length && !op.force) throw new Error(`${labelOf(target, indexById(state))} is used by ${users.join(', ')}, which would stop working. Pass force to delete it anyway.`)
        if (users.length) notes.push(`This breaks ${users.join(', ')}.`)
        state = state.filter((r) => r.id !== target.id)
        steps.push({
          backup: target,
          run: async (bridge) => {
            if (target.type === 'sensor_rule') await deleteSensorRule(bridge, target)
            else await bridge.clip('DELETE', `resource/${target.type}/${target.id}`)
          }
        })
        return
      }
      case 'sensor_rule':
      case 'light_levels': {
        const current = state
        const prepared = op.action === 'sensor_rule' ? prepareSensorRule(op.rule, current) : prepareLightLevels(op.levels, current)
        const replaced = op.action === 'sensor_rule' ? current.find((r) => r.type === 'sensor_rule' && r.metadata?.name?.toLowerCase() === op.rule.name.trim().toLowerCase()) : undefined
        state = prepared.after
        for (const n of prepared.notes) if (!notes.includes(n)) notes.push(n)
        steps.push({ backup: replaced, run: prepared.run })
        return
      }
    }
  })
  return { after: state, notes, steps }
}

// ---------- plan and apply ----------

/** Targets are pinned to ids, so a rename between planning and applying can't redirect the change. */
function pinTargets(operations: Operation[], state: State): Operation[] {
  return operations.map((op) => {
    if ((op.action !== 'update' && op.action !== 'delete') || op.target.includes('$created:')) return op
    const r = resolveTarget(op.target, state)
    return { ...op, target: `${r.type}/${r.id}` }
  })
}

let planCount = 0

export async function makePlan(bridge: HueBridge, operations: Operation[], extraNotes: string[] = []): Promise<Plan> {
  if (!operations.length) throw new Error('Nothing to plan')
  const state = await readState(bridge)
  const pinned = pinTargets(operations, state)
  const { after, notes } = prepare(pinned, state)
  return { id: `plan-${++planCount}-${Math.random().toString(36).slice(2, 8)}`, operations: pinned, lines: diff(state, after), notes: [...extraNotes, ...notes], createdAt: Date.now() }
}

/** Applies a plan, unless the bridge has changed so that the from → to that was shown no longer holds. */
export async function applyPlan(bridge: HueBridge, plan: Plan): Promise<Outcome> {
  const before = await readState(bridge)
  const { after, steps } = prepare(plan.operations, before)
  const now = diff(before, after)
  if (now.join('\n') !== plan.lines.join('\n')) {
    throw new Error('The bridge changed since this plan was shown, so nothing was applied. Make a new plan and show it again.')
  }
  const backups: string[] = []
  const created: Created = new Map()
  let done = 0
  try {
    for (const step of steps) {
      if (step.backup) backups.push(saveBackup(step.backup))
      await step.run(bridge, created)
      done++
    }
  } catch (err) {
    const partial = done ? ` The ${done} before it ${done === 1 ? 'was' : 'were'} applied.` : ''
    const kept = backups.length ? ` Backups: ${backups.join(', ')}` : ''
    throw new Error(`Step ${done + 1} of ${steps.length} failed: ${(err as Error).message}.${partial}${kept}`)
  }
  await new Promise((r) => setTimeout(r, SETTLE_MS))
  return { lines: diff(before, await readState(bridge)), backups }
}

// ---------- backups ----------

export function saveBackup(resource: Resource): string {
  const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${resource.type}-${resource.id}.json`
  writePrivate(path.join(BACKUP_DIR, name), resource)
  return name
}

export interface BackupInfo {
  file: string
  type: string
  name: string
}

export function listBackups(): BackupInfo[] {
  let files: string[] = []
  try {
    files = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.json'))
  } catch {
    return []
  }
  return files.sort().reverse().map((file) => {
    const saved = readBackup(file)
    return { file, type: saved.type, name: saved.metadata?.name ?? saved.id }
  })
}

function readBackup(file: string): Resource {
  // Only files from the backup folder, whatever path is asked for.
  const full = path.join(BACKUP_DIR, path.basename(file))
  if (!fs.existsSync(full)) throw new Error(`No backup named ${path.basename(file)}`)
  return JSON.parse(fs.readFileSync(full, 'utf8')) as Resource
}

/** Saves everything on the bridge in one file: scenes, automations, switches, sensor rules and what each light is doing. */
export async function saveFullBackup(bridge: HueBridge): Promise<{ file: string; summary: string }> {
  const resources = await readState(bridge)
  const file = saveBackup({ id: 'all', type: 'full_backup', metadata: { name: 'Everything on the bridge' }, resources })
  const count = (type: string, one: string): string | null => {
    const n = resources.filter((r) => r.type === type).length
    return n ? `${n} ${one}${n === 1 ? '' : 's'}` : null
  }
  const parts = [count('room', 'room'), count('zone', 'zone'), count('scene', 'scene'), count('smart_scene', 'smart scene'), count('behavior_instance', 'automation or switch setup'), count('sensor_rule', 'sensor rule')]
  return { file, summary: parts.filter(Boolean).join(', ') }
}

/** What a restore puts back, in the order that lets later items refer to earlier ones. */
const RESTORED_FIELDS: Record<string, string[]> = {
  room: ['metadata', 'children'],
  zone: ['metadata', 'children'],
  scene: ['metadata', 'actions', 'palette', 'speed', 'auto_dynamic'],
  smart_scene: ['metadata', 'week_timeslots', 'transition_duration'],
  behavior_instance: ['metadata', 'enabled', 'configuration'],
  light_levels: [],
  sensor_rule: []
}

export interface Restore {
  operations: Operation[]
  notes: string[]
}

/**
 * The operations that put a backup back: updates for what still exists, new resources for what was
 * deleted, nothing for what already matches. `item` ("scene/Relax") picks one thing out of a full backup.
 */
export async function restoreOperations(bridge: HueBridge, file: string, item?: string): Promise<Restore> {
  const backup = readBackup(file)
  const full = backup.type === 'full_backup'
  const wanted: State = !full ? [backup] : item ? [resolveTarget(item, backup.resources)] : backup.resources
  if (wanted.length === 1 && !(wanted[0].type in RESTORED_FIELDS)) throw new Error(`Restoring a ${wanted[0].type} isn't supported`)

  const state = await readState(bridge)
  const byId = indexById(state)
  const operations: Operation[] = []
  const notes: string[] = []
  /** Old ids of deleted things → the placeholder for their replacement. */
  const replaced = new Map<string, string>()
  const relink = <T>(value: T): T => {
    let text = JSON.stringify(value)
    for (const [old, placeholder] of replaced) text = text.replaceAll(old, placeholder)
    return JSON.parse(text)
  }

  for (const type of Object.keys(RESTORED_FIELDS)) {
    for (const saved of wanted.filter((r) => r.type === type)) {
      const name = saved.metadata?.name ?? saved.id
      if (type === 'light_levels') {
        const current = state.find((r) => r.id === saved.id)
        if (!current) notes.push(`The light sensor "${name}" is gone, so its levels can't be restored.`)
        else if (current.dark_below !== saved.dark_below || current.bright_from !== saved.bright_from) {
          operations.push({ action: 'light_levels', levels: { sensor: current.metadata!.name, dark_below: saved.dark_below, bright_from: saved.bright_from } })
        }
        continue
      }
      if (type === 'sensor_rule') {
        const current = state.find((r) => r.type === type && r.metadata?.name === name)
        if (current && !diff([current], [{ ...saved, id: current.id }]).length) continue
        if (saved.custom) {
          notes.push(`The rule "${name}" wasn't made by hue-mcp, so it can't be restored automatically.`)
          continue
        }
        const { when, for_minutes, between, turn, brightness, kelvin, lights, watch, sensor, enabled } = saved
        operations.push({ action: 'sensor_rule', rule: { name, when, for_minutes, between, turn, brightness, kelvin, lights, watch, sensor, enabled } })
        continue
      }
      const body = relink(Object.fromEntries(RESTORED_FIELDS[type].filter((f) => saved[f] !== undefined).map((f) => [f, saved[f]])))
      const current = byId.get(saved.id)
      if (current) {
        // Only what differs: the bridge refuses some fields on some resources even when unchanged.
        const changed = Object.fromEntries(Object.entries(body).filter(([k, v]) => diff([{ ...current, [k]: undefined }], [{ ...current, [k]: v }]).join() !== diff([{ ...current, [k]: undefined }], [current]).join()))
        if (Object.keys(changed).length) operations.push({ action: 'update', target: `${type}/${saved.id}`, body: changed })
        continue
      }
      if (saved.group) body.group = relink(saved.group)
      if (saved.script_id) body.script_id = saved.script_id
      operations.push({ action: 'create', type, body })
      replaced.set(saved.id, `$created:${operations.length}`)
    }
  }
  if (full && !item) notes.push('Anything added since this backup is kept. Whether lights are on, and their current look, isn\'t restored.')
  return { operations, notes }
}
