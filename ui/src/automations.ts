// Bridge-side automations ("behavior instances"). Hue doesn't document these script
// configurations; the shapes below were confirmed against the bridge's own validator.

import { groupName, nameOf } from './store'
import type { Ref, Resource } from './types'

export const SCRIPT_IDS = {
  wake: 'ff8957e3-2eb9-4699-a0c8-ad2cb3ede704',
  sleep: '7e571ac6-f363-42e1-809a-4cbf6523ed72',
  schedule: '7238c707-8693-4f19-9095-ccdc1444d228',
  timer: 'e73bc72d-96b1-46f8-aa57-729861f80c78'
} as const

export type Kind = keyof typeof SCRIPT_IDS

// The bridge also ships a second go-to-sleep script with the same configuration.
const NATIVE_SLEEP = 'a5624529-bd7e-4bc8-9d2f-9200476f106e'

export const KIND_LABEL: Record<Kind, string> = {
  wake: 'Wake up',
  sleep: 'Go to sleep',
  schedule: 'Schedule',
  timer: 'Timer'
}

export const KIND_HINT: Record<Kind, string> = {
  wake: 'Lights fade up gradually before a set time.',
  sleep: 'Lights fade down gradually, then turn off or to a nightlight.',
  schedule: 'Recall a scene at a set time.',
  timer: 'Recall a scene after a countdown.'
}

export function kindOf(instance: Resource): Kind | null {
  if (instance.script_id === NATIVE_SLEEP) return 'sleep'
  const entry = Object.entries(SCRIPT_IDS).find(([, id]) => id === instance.script_id)
  return entry ? (entry[0] as Kind) : null
}

export const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const

export interface Draft {
  kind: Kind
  name: string
  enabled: boolean
  groups: Ref[]
  days: string[]
  time: string // "HH:MM"
  endTime: string | null
  fadeMinutes: number
  style: string
  endBrightness: number
  autoOffMinutes: number | null
  endState: 'turn_off' | 'nightlight'
  durationMinutes: number
  /** Scene or smart scene to recall, keyed by group id (schedule and timer). */
  recalls: Record<string, Ref | null>
}

export function newDraft(kind: Kind): Draft {
  return {
    kind,
    name: KIND_LABEL[kind],
    enabled: true,
    groups: [],
    days: kind === 'schedule' ? [] : [...DAYS.slice(0, 5)],
    time: kind === 'sleep' ? '22:30' : '07:00',
    endTime: null,
    fadeMinutes: kind === 'sleep' ? 15 : 30,
    style: kind === 'sleep' ? 'sunset' : 'sunrise',
    endBrightness: 100,
    autoOffMinutes: null,
    endState: 'turn_off',
    durationMinutes: 15,
    recalls: {}
  }
}

const toHHMM = (t?: { hour: number; minute: number }): string =>
  t ? `${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}` : '07:00'

const fromHHMM = (s: string): { hour: number; minute: number } => {
  const [hour, minute] = s.split(':').map(Number)
  return { hour, minute }
}

const minutes = (d?: { seconds?: number }): number | null => (d?.seconds ? Math.round(d.seconds / 60) : null)

export function draftFrom(instance: Resource): Draft {
  const kind = kindOf(instance)!
  const c = instance.configuration ?? {}
  const draft = newDraft(kind)
  draft.name = nameOf(instance)
  draft.enabled = !!instance.enabled
  draft.groups = (c.where ?? []).map((w: { group: Ref }) => w.group).filter(Boolean)
  if (kind === 'schedule') {
    draft.days = c.when_extended?.recurrence_days ?? []
    draft.time = toHHMM(c.when_extended?.start_at?.time_point?.time)
    draft.endTime = c.when_extended?.end_at ? toHHMM(c.when_extended.end_at.time_point?.time) : null
  } else if (c.when) {
    draft.days = c.when.recurrence_days ?? []
    draft.time = toHHMM(c.when.time_point?.time)
  }
  draft.fadeMinutes = minutes(c.fade_in_duration ?? c.fade_out_duration) ?? draft.fadeMinutes
  draft.style = c.style ?? draft.style
  draft.endBrightness = c.end_brightness ?? 100
  draft.autoOffMinutes = minutes(c.turn_lights_off_after)
  draft.endState = c.end_state ?? 'turn_off'
  draft.durationMinutes = minutes(c.duration) ?? 15
  for (const w of c.what ?? []) if (w.group) draft.recalls[w.group.rid] = w.recall ?? null
  return draft
}

/** Problems that would stop the bridge accepting the draft, in plain words. */
export function validate(d: Draft): string | null {
  if (!d.name.trim()) return 'Give it a name.'
  if (!d.groups.length) return 'Pick at least one room or zone.'
  if ((d.kind === 'wake' || d.kind === 'sleep') && !d.days.length) return 'Pick at least one day.'
  if ((d.kind === 'schedule' || d.kind === 'timer') && d.groups.some((g) => !d.recalls[g.rid])) return 'Pick a scene for each room.'
  if (d.kind === 'timer' && !(d.durationMinutes > 0)) return 'Set a duration.'
  return null
}

/**
 * Builds the configuration for the bridge. When editing, fields this app doesn't manage
 * (e.g. specific lights picked in the Hue app) are carried over from the original.
 */
export function toConfig(d: Draft, original?: Record<string, any>): Record<string, unknown> {
  const config: Record<string, any> = { ...(original ?? {}) }
  const originalWhere: { group: Ref }[] = original?.where ?? []
  config.where = d.groups.map((g) => originalWhere.find((w) => w.group?.rid === g.rid) ?? { group: g })
  const when = { time_point: { type: 'time', time: fromHHMM(d.time) }, recurrence_days: d.days }

  switch (d.kind) {
    case 'wake':
      config.when = when
      config.fade_in_duration = { seconds: d.fadeMinutes * 60 }
      config.style = d.style
      config.end_brightness = d.endBrightness
      if (d.autoOffMinutes) config.turn_lights_off_after = { seconds: d.autoOffMinutes * 60 }
      else delete config.turn_lights_off_after
      break
    case 'sleep':
      config.when = when
      config.fade_out_duration = { seconds: d.fadeMinutes * 60 }
      config.style = d.style
      config.end_state = d.endState
      break
    case 'schedule': {
      const extended: Record<string, unknown> = { start_at: { time_point: { type: 'time', time: fromHHMM(d.time) } } }
      if (d.endTime) extended.end_at = { time_point: { type: 'time', time: fromHHMM(d.endTime) } }
      if (d.days.length) extended.recurrence_days = d.days
      config.when_extended = extended
      config.what = d.groups.map((g) => ({ group: g, recall: d.recalls[g.rid] }))
      break
    }
    case 'timer':
      config.duration = { seconds: Math.round(d.durationMinutes * 60) }
      config.what = d.groups.map((g) => ({ group: g, recall: d.recalls[g.rid] }))
      break
  }
  return config
}

const DAY_SHORT: Record<string, string> = {
  monday: 'Mon',
  tuesday: 'Tue',
  wednesday: 'Wed',
  thursday: 'Thu',
  friday: 'Fri',
  saturday: 'Sat',
  sunday: 'Sun'
}

export function describeDays(days: string[]): string {
  const set = new Set(days)
  if (set.size === 0) return 'Once'
  if (set.size === 7) return 'Every day'
  if (set.size === 5 && DAYS.slice(0, 5).every((d) => set.has(d))) return 'Weekdays'
  if (set.size === 2 && set.has('saturday') && set.has('sunday')) return 'Weekends'
  return DAYS.filter((d) => set.has(d))
    .map((d) => DAY_SHORT[d])
    .join(', ')
}

const formatTime = (hhmm: string): string => {
  const { hour, minute } = fromHHMM(hhmm)
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

/** One-line summary for the automation list. */
export function describe(instance: Resource, resources: Map<string, Resource>): string {
  const kind = kindOf(instance)
  if (!kind) return ''
  const d = draftFrom(instance)
  const where = d.groups.map((g) => groupName(resources.get(g.rid))).join(', ')
  const sceneNames = Object.values(d.recalls)
    .filter(Boolean)
    .map((r) => nameOf(resources.get(r!.rid)))
  switch (kind) {
    case 'wake':
      return `${describeDays(d.days)} at ${formatTime(d.time)} · ${d.fadeMinutes} min ${d.style === 'sunrise' ? 'sunrise' : 'fade'} to ${d.endBrightness}% · ${where}`
    case 'sleep':
      return `${describeDays(d.days)} at ${formatTime(d.time)} · ${d.fadeMinutes} min fade to ${d.endState === 'nightlight' ? 'nightlight' : 'off'} · ${where}`
    case 'schedule':
      return `${describeDays(d.days)} at ${formatTime(d.time)}${d.endTime ? `–${formatTime(d.endTime)}` : ''} · ${sceneNames.join(', ')} · ${where}`
    case 'timer':
      return `${d.durationMinutes} min · then ${sceneNames.join(', ')} · ${where}`
  }
}
