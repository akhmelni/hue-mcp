// Switch and dial configurations ("Hue Accessories" behavior instances). There is exactly
// one per device, and creating a second one replaces the first, so this module only ever
// edits an existing configuration in place. Shapes were confirmed against the bridge.

import type { Ref, Resource } from './types'

type Resources = Map<string, Resource>
type Raw = Record<string, any>

export type SimpleAction = 'all_off' | 'home_off' | 'do_nothing'

export type Press =
  | { kind: 'scene'; scene: Ref | null; withOff: boolean }
  | { kind: 'cycle'; scenes: (Ref | null)[]; withOff: boolean }
  | { kind: 'time'; slots: { time: string; scene: Ref | null }[]; withOff: boolean }
  | { kind: SimpleAction }
  | { kind: 'none' }
  /** Something set up in the Hue app this editor doesn't model; kept exactly as is. */
  | { kind: 'custom'; raw: unknown }

export type DimOn = { kind: 'last_on' } | { kind: 'scene'; scene: Ref | null } | { kind: 'custom'; raw: unknown }

export interface ButtonDraft {
  id: string
  controlId: number
  where: Ref | null
  /** Set when the Hue app targets several groups; preserved untouched. */
  rawWhere?: unknown
  short: Press
  long: Press
}

export interface RotaryDraft {
  id: string
  where: Ref | null
  rawWhere?: unknown
  dimOn: DimOn
}

export interface AccessoryDraft {
  buttons: ButtonDraft[]
  rotaries: RotaryDraft[]
}

export const PRESS_LABEL: Record<Press['kind'], string> = {
  scene: 'Recall a scene',
  cycle: 'Cycle through scenes',
  time: 'Scene by time of day',
  all_off: 'Turn lights off',
  home_off: 'Turn whole home off',
  do_nothing: 'Do nothing',
  none: 'Nothing',
  custom: 'Custom (set in Hue app)'
}

const recallOf = (entry: Raw | undefined): Ref | null => entry?.action?.recall ?? null
const recallEntry = (scene: Ref | null): Raw => ({ action: { recall: scene } })
const pad = (n: number): string => String(n).padStart(2, '0')

function parseWhere(where: Raw[] | undefined): { where: Ref | null; rawWhere?: unknown } {
  if (where?.length === 1 && where[0].group && Object.keys(where[0]).length === 1) return { where: where[0].group }
  return { where: null, rawWhere: where }
}

function parsePress(raw: Raw | undefined): Press {
  if (!raw) return { kind: 'none' }
  if (typeof raw.action === 'string' && ['all_off', 'home_off', 'do_nothing'].includes(raw.action)) return { kind: raw.action as SimpleAction }
  const single = raw.recall_single_extended
  if (single && single.actions?.length === 1) return { kind: 'scene', scene: recallOf(single.actions[0]), withOff: !!single.with_off?.enabled }
  const cycle = raw.scene_cycle_extended
  if (cycle && cycle.slots?.every((s: Raw[]) => s.length === 1)) {
    return { kind: 'cycle', scenes: cycle.slots.map((s: Raw[]) => recallOf(s[0])), withOff: !!cycle.with_off?.enabled }
  }
  const timed = raw.time_based_extended
  if (timed && timed.slots?.every((s: Raw) => s.actions?.length === 1)) {
    return {
      kind: 'time',
      slots: timed.slots.map((s: Raw) => ({ time: `${pad(s.start_time.hour)}:${pad(s.start_time.minute)}`, scene: recallOf(s.actions[0]) })),
      withOff: !!timed.with_off?.enabled
    }
  }
  return { kind: 'custom', raw }
}

function serializePress(p: Press): Raw | undefined {
  switch (p.kind) {
    case 'scene':
      return { recall_single_extended: { actions: [recallEntry(p.scene)], with_off: { enabled: p.withOff } } }
    case 'cycle':
      return { scene_cycle_extended: { slots: p.scenes.map((s) => [recallEntry(s)]), with_off: { enabled: p.withOff } } }
    case 'time': {
      const slots = [...p.slots]
        .sort((a, b) => a.time.localeCompare(b.time))
        .map((s) => {
          const [hour, minute] = s.time.split(':').map(Number)
          return { start_time: { hour, minute }, actions: [recallEntry(s.scene)] }
        })
      return { time_based_extended: { slots, with_off: { enabled: p.withOff } } }
    }
    case 'none':
      return undefined
    case 'custom':
      return p.raw as Raw
    default:
      return { action: p.kind }
  }
}

function parseDimOn(raw: Raw | undefined): DimOn {
  const list = raw?.recall_single
  if (list?.length === 1 && list[0].action === 'last_on') return { kind: 'last_on' }
  if (list?.length === 1 && list[0].action?.recall) return { kind: 'scene', scene: list[0].action.recall }
  return { kind: 'custom', raw }
}

function serializeDimOn(d: DimOn): unknown {
  if (d.kind === 'last_on') return { recall_single: [{ action: 'last_on' }] }
  if (d.kind === 'scene') return { recall_single: [recallEntry(d.scene)] }
  return d.raw
}

/** The configuration for a device, if the Hue app has set one up. */
export function configFor(device: Resource, resources: Resources): Resource | undefined {
  return [...resources.values()].find((r) => r.type === 'behavior_instance' && r.configuration?.device?.rid === device.id)
}

export function parseConfig(config: Raw, resources: Resources): AccessoryDraft {
  const buttons = Object.entries<Raw>(config.buttons ?? {}).map(([id, b]) => ({
    id,
    controlId: resources.get(id)?.metadata?.control_id ?? 0,
    ...parseWhere(b.where),
    short: parsePress(b.on_short_release),
    long: parsePress(b.on_long_press)
  }))
  const rotaries = Object.entries<Raw>(config.rotaries ?? {}).map(([id, r]) => ({
    id,
    ...parseWhere(r.where),
    dimOn: parseDimOn(r.on_dim_on)
  }))
  return { buttons: buttons.sort((a, b) => a.controlId - b.controlId), rotaries }
}

/** Writes the draft back over the original, keeping every field this editor doesn't manage. */
export function toConfig(draft: AccessoryDraft, original: Raw): Raw {
  const config: Raw = structuredClone(original)
  const where = (d: { where: Ref | null; rawWhere?: unknown }): unknown => (d.where ? [{ group: d.where }] : d.rawWhere)
  for (const b of draft.buttons) {
    const out: Raw = { ...config.buttons[b.id], where: where(b), on_short_release: serializePress(b.short) }
    const long = serializePress(b.long)
    if (long) out.on_long_press = long
    else delete out.on_long_press
    config.buttons[b.id] = out
  }
  for (const r of draft.rotaries) {
    config.rotaries[r.id] = { ...config.rotaries[r.id], where: where(r), on_dim_on: serializeDimOn(r.dimOn) }
  }
  return config
}

function pressProblem(p: Press, label: string): string | null {
  if (p.kind === 'scene' && !p.scene) return `${label}: pick a scene.`
  if (p.kind === 'cycle' && (p.scenes.length < 2 || p.scenes.some((s) => !s))) return `${label}: pick at least two scenes to cycle through.`
  if (p.kind === 'time') {
    if (!p.slots.length || p.slots.some((s) => !s.scene || !s.time)) return `${label}: give every time slot a time and a scene.`
    if (new Set(p.slots.map((s) => s.time)).size !== p.slots.length) return `${label}: two slots start at the same time.`
  }
  return null
}

export function validate(draft: AccessoryDraft): string | null {
  for (const b of draft.buttons) {
    const name = `Button ${b.controlId}`
    if (!b.where && !b.rawWhere) return `${name}: pick a room or zone.`
    if (b.short.kind === 'none') return `${name}: a press needs an action.`
    const problem = pressProblem(b.short, `${name} press`) ?? pressProblem(b.long, `${name} long press`)
    if (problem) return problem
  }
  for (const r of draft.rotaries) {
    if (!r.where && !r.rawWhere) return 'Dial: pick a room or zone.'
    if (r.dimOn.kind === 'scene' && !r.dimOn.scene) return 'Dial: pick a scene.'
  }
  return null
}

/** Default settings when switching a press to a different kind. */
export function pressOfKind(kind: Press['kind'], previous: Press): Press {
  const scene = previous.kind === 'scene' ? previous.scene : null
  const withOff = 'withOff' in previous ? previous.withOff : false
  switch (kind) {
    case 'scene':
      return { kind, scene, withOff }
    case 'cycle':
      return { kind, scenes: [scene, null], withOff }
    case 'time':
      return { kind, slots: [{ time: '07:00', scene }, { time: '20:00', scene: null }], withOff }
    case 'custom':
      return previous
    default:
      return { kind }
  }
}
