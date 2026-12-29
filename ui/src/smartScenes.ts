// Smart scenes: a weekly timeline that switches between ordinary scenes. Each "schedule" covers
// some weekdays and holds time slots (start → scene). A slot starts at a clock time or at sunset
// (the bridge works sunset out from its location). The bridge fades between slots over
// transition_duration (milliseconds).

import { DAYS } from './automations'
import { byType, nameOf } from './store'
import type { Resource } from './types'

export type SlotKind = 'time' | 'sunset' | 'other'

export interface Slot {
  kind: SlotKind
  /** "HH:MM"; only meaningful for kind "time". */
  time: string
  sceneId: string
  /** The bridge's original timeslot, so fields this editor doesn't know about survive a save. */
  raw?: any
}

export interface Schedule {
  key: number
  days: string[]
  slots: Slot[]
}

export interface SmartDraft {
  name: string
  transitionMs: number
  schedules: Schedule[]
}

/** Today's sunset as minutes since midnight, or null if the bridge has no location. */
export type Sunset = number | null

let nextKey = 1

const pad = (n: number): string => String(n).padStart(2, '0')
export const hhmm = (minutes: number): string => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`
/** "4:29 PM" */
export const clock12 = (minutes: number): string => {
  const h = Math.floor(minutes / 60) % 24
  return `${h % 12 || 12}:${pad(minutes % 60)} ${h < 12 ? 'AM' : 'PM'}`
}

export function sunsetToday(resources: Map<string, Resource>): Sunset {
  const geo = byType(resources, 'geolocation')[0]
  const at: string | undefined = geo?.is_configured ? geo.sun_today?.sunset_time : undefined
  if (!at) return null
  const [h, m] = at.split(':').map(Number)
  return h * 60 + m
}

function slotFrom(raw: any): Slot {
  const start = raw?.start_time
  const kind: SlotKind = start?.kind === 'time' ? 'time' : start?.kind === 'sunset' ? 'sunset' : 'other'
  const time = start?.time ? `${pad(start.time.hour ?? 0)}:${pad(start.time.minute ?? 0)}` : '00:00'
  return { kind, time, sceneId: raw?.target?.rid ?? '', raw }
}

export function draftFromSmartScene(scene: Resource): SmartDraft {
  return {
    name: nameOf(scene),
    transitionMs: scene.transition_duration ?? 60000,
    schedules: (scene.week_timeslots ?? []).map((w: any) => ({
      key: nextKey++,
      days: [...(w.recurrence ?? [])],
      slots: (w.timeslots ?? []).map(slotFrom)
    }))
  }
}

export const emptySchedule = (days: string[]): Schedule => ({ key: nextKey++, days, slots: [] })

/**
 * When a slot starts today, in minutes since midnight. A sunset slot uses today's sunset
 * (6 PM if the bridge doesn't know it yet); slots of an unknown kind sort last.
 */
export function minutesOf(slot: Slot, sunset: Sunset): number {
  if (slot.kind === 'sunset') return sunset ?? 18 * 60
  if (slot.kind === 'other') return 24 * 60
  const [h, m] = slot.time.split(':').map(Number)
  return h * 60 + m
}

export const sortedSlots = (slots: Slot[], sunset: Sunset): Slot[] => [...slots].sort((a, b) => minutesOf(a, sunset) - minutesOf(b, sunset))

export function describeStart(slot: Slot, sunset: Sunset): string {
  if (slot.kind === 'time') return slot.time
  if (slot.kind === 'sunset') return sunset === null ? 'At sunset' : `At sunset (${clock12(sunset)} today)`
  const kind = slot.raw?.start_time?.kind
  return kind ? String(kind).replace(/_/g, ' ') : 'Unknown start'
}

export function validateSmart(d: SmartDraft, resources: Map<string, Resource>): string | null {
  const name = d.name.trim()
  if (!name) return 'Give the smart scene a name.'
  if (name.length > 32) return 'Names can be at most 32 characters.'
  if (!d.schedules.length) return 'Add at least one schedule.'
  const seen = new Set<string>()
  for (const s of d.schedules) {
    if (!s.days.length) return 'Every schedule needs at least one day.'
    for (const day of s.days) {
      if (seen.has(day)) return `${day[0].toUpperCase()}${day.slice(1)} is in more than one schedule.`
      seen.add(day)
    }
    if (!s.slots.length) return 'Every schedule needs at least one time slot.'
    if (s.slots.filter((slot) => slot.kind === 'sunset').length > 1) return 'A schedule can have only one sunset slot.'
    if (s.slots.some((slot) => slot.kind === 'sunset') && sunsetToday(resources) === null) {
      return "The bridge doesn't know your location, so it can't work out sunset. Set its location first."
    }
    const times = new Set<string>()
    for (const slot of s.slots) {
      if (!slot.sceneId) return 'Choose a scene for every time slot.'
      if (resources.get(slot.sceneId)?.type !== 'scene') return 'A time slot points to a scene that no longer exists.'
      if (slot.kind === 'time') {
        if (times.has(slot.time)) return `Two slots start at ${slot.time}.`
        times.add(slot.time)
      }
    }
  }
  return null
}

function slotToApi(slot: Slot): any {
  const base = slot.raw ? structuredClone(slot.raw) : {}
  if (slot.kind === 'time') {
    const [hour, minute] = slot.time.split(':').map(Number)
    base.start_time = { ...(base.start_time ?? {}), kind: 'time', time: { hour, minute, second: 0 } }
  } else if (slot.kind === 'sunset') {
    // The bridge reports sunset slots with a placeholder midnight time but rejects any write that
    // includes it (even one that only changes the fade), so send the sunset kind alone.
    const { time: _placeholder, ...rest } = base.start_time ?? {}
    base.start_time = { ...rest, kind: 'sunset' }
  }
  base.target = { rid: slot.sceneId, rtype: 'scene' }
  return base
}

/**
 * The PUT body for a smart scene. Slots are saved in today's order, so a sunset slot sits between
 * the clock times around it, the way the bridge itself stores it. Keeps the original image and any
 * slot fields this editor doesn't know about.
 */
export function toSmartBody(d: SmartDraft, original: Resource, sunset: Sunset): Record<string, unknown> {
  return {
    metadata: { ...(original.metadata ?? {}), name: d.name.trim() },
    transition_duration: d.transitionMs,
    week_timeslots: d.schedules.map((s) => ({
      timeslots: sortedSlots(s.slots, sunset).map(slotToApi),
      recurrence: DAYS.filter((day) => s.days.includes(day))
    }))
  }
}
