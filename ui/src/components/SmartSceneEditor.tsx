import { useState } from 'react'
import { DAYS } from '../automations'
import { sceneSwatch } from '../scenes'
import {
  describeStart,
  draftFromSmartScene,
  emptySchedule,
  clock12,
  hhmm,
  minutesOf,
  sortedSlots,
  sunsetToday,
  toSmartBody,
  validateSmart,
  type Schedule,
  type Slot,
  type SlotKind,
  type SmartDraft,
  type Sunset
} from '../smartScenes'
import { groupName, nameOf, scenesFor, useHue } from '../store'
import type { Resource } from '../types'
import { Modal } from './controls'

type Resources = Map<string, Resource>

const FADE_OPTIONS = [
  { ms: 0, label: 'Instantly' },
  { ms: 10_000, label: '10 seconds' },
  { ms: 30_000, label: '30 seconds' },
  { ms: 60_000, label: '1 minute' },
  { ms: 120_000, label: '2 minutes' },
  { ms: 300_000, label: '5 minutes' },
  { ms: 600_000, label: '10 minutes' },
  { ms: 1_800_000, label: '30 minutes' }
]

function fadeLabel(ms: number): string {
  return FADE_OPTIONS.find((o) => o.ms === ms)?.label ?? (ms % 60000 === 0 ? `${ms / 60000} minutes` : `${Math.round(ms / 1000)} seconds`)
}

/** A 24-hour strip showing which scene plays when today. Before the first slot, the last one carries over from the night before. */
function Timeline({ slots, resources, sunset }: { slots: Slot[]; resources: Resources; sunset: Sunset }) {
  const timed = sortedSlots(slots, sunset).filter((s) => s.kind !== 'other' && s.sceneId)
  if (!timed.length) return <div className="timeline empty" />
  const day = 24 * 60
  const at = (s: Slot): number => minutesOf(s, sunset)
  const segments: { from: number; to: number; slot: Slot }[] = []
  if (at(timed[0]) > 0) segments.push({ from: 0, to: at(timed[0]), slot: timed[timed.length - 1] })
  timed.forEach((slot, i) => segments.push({ from: at(slot), to: i + 1 < timed.length ? at(timed[i + 1]) : day, slot }))
  return (
    <div>
      <div className="timeline">
        {segments
          .filter((s) => s.to > s.from)
          .map((s) => {
            const scene = resources.get(s.slot.sceneId)
            return (
              <div
                key={`${s.from}-${s.slot.sceneId}`}
                className={`timeline-segment ${s.slot.kind === 'sunset' && s.from === at(s.slot) ? 'is-sunset' : ''}`}
                style={{ width: `${((s.to - s.from) / day) * 100}%`, background: sceneSwatch(scene) ?? 'var(--surface-3)' }}
                title={`${nameOf(scene)} · ${describeStart(s.slot, sunset)}`}
              />
            )
          })}
      </div>
      <div className="timeline-ticks muted small">
        <span>0:00</span>
        <span>6:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>24:00</span>
      </div>
    </div>
  )
}

function SlotRow({
  slot,
  scenes,
  resources,
  sunset,
  sunsetTaken,
  onChange,
  onRemove
}: {
  slot: Slot
  scenes: Resource[]
  resources: Resources
  sunset: Sunset
  /** Another slot in this schedule already starts at sunset. */
  sunsetTaken: boolean
  onChange: (s: Slot) => void
  onRemove: () => void
}) {
  // Keep a scene from another group selectable if the bridge already points at it.
  const options = scenes.some((s) => s.id === slot.sceneId) || !resources.get(slot.sceneId) ? scenes : [...scenes, resources.get(slot.sceneId)!]
  const setKind = (kind: SlotKind): void =>
    // Switching back from sunset starts from today's sunset time, so the slot stays roughly where it was.
    onChange({ ...slot, kind, time: kind === 'time' && slot.kind === 'sunset' && sunset !== null ? hhmm(sunset) : slot.time })

  return (
    <div className="slot-row">
      {slot.kind === 'other' ? (
        <span className="slot-fixed" title="This kind of start can only be changed in the Hue app">
          {describeStart(slot, sunset)}
        </span>
      ) : (
        <div className="slot-start">
          <select value={slot.kind} aria-label="Starts" onChange={(e) => setKind(e.target.value as SlotKind)}>
            <option value="time">At</option>
            <option value="sunset" disabled={sunset === null || (sunsetTaken && slot.kind !== 'sunset')}>
              At sunset{sunset === null ? ' (set bridge location)' : ''}
            </option>
          </select>
          {slot.kind === 'time' ? (
            <input type="time" value={slot.time} aria-label="Start time" onChange={(e) => onChange({ ...slot, time: e.target.value })} />
          ) : (
            <span className="slot-sunset muted" title="Moves with the seasons">
              {sunset === null ? 'unknown' : `${clock12(sunset)} today`}
            </span>
          )}
        </div>
      )}
      <span className="slot-swatch" style={{ background: sceneSwatch(resources.get(slot.sceneId)) ?? 'var(--surface-3)' }} />
      <select value={slot.sceneId} aria-label="Scene" onChange={(e) => onChange({ ...slot, sceneId: e.target.value })}>
        {!slot.sceneId && <option value="">Choose a scene…</option>}
        {slot.sceneId && !resources.get(slot.sceneId) && <option value={slot.sceneId}>Missing scene</option>}
        {options.map((s) => (
          <option key={s.id} value={s.id}>
            {nameOf(s)}
          </option>
        ))}
      </select>
      <button type="button" className="icon-button" aria-label="Remove time slot" onClick={onRemove}>
        ×
      </button>
    </div>
  )
}

function nextTime(slots: Slot[], sunset: Sunset): string {
  const last = sortedSlots(slots, sunset).filter((s) => s.kind !== 'other').pop()
  if (!last) return '07:00'
  return hhmm(Math.min(minutesOf(last, sunset) + 120, 23 * 60 + 30))
}

function ScheduleCard({
  schedule,
  scenes,
  resources,
  sunset,
  canRemove,
  onChange,
  onRemove
}: {
  schedule: Schedule
  scenes: Resource[]
  resources: Resources
  sunset: Sunset
  canRemove: boolean
  onChange: (s: Schedule) => void
  onRemove: () => void
}) {
  const toggleDay = (day: string): void =>
    onChange({ ...schedule, days: schedule.days.includes(day) ? schedule.days.filter((d) => d !== day) : [...schedule.days, day] })
  const setSlot = (i: number, slot: Slot): void => onChange({ ...schedule, slots: schedule.slots.map((s, j) => (j === i ? slot : s)) })
  // Show slots in today's order without reordering the underlying list while someone is typing a time.
  const order = schedule.slots.map((slot, i) => ({ slot, i })).sort((a, b) => minutesOf(a.slot, sunset) - minutesOf(b.slot, sunset))
  const hasSunset = schedule.slots.some((s) => s.kind === 'sunset')

  return (
    <div className="schedule-card">
      <div className="schedule-head">
        <div className="chip-row">
          {DAYS.map((day) => (
            <button key={day} type="button" className={`chip day ${schedule.days.includes(day) ? 'is-active' : ''}`} onClick={() => toggleDay(day)}>
              {day.slice(0, 3)}
            </button>
          ))}
        </div>
        {canRemove && (
          <button type="button" className="danger-text" onClick={onRemove}>
            Remove
          </button>
        )}
      </div>
      <Timeline slots={schedule.slots} resources={resources} sunset={sunset} />
      <div className="smart-slot-list">
        {order.map(({ slot, i }) => (
          <SlotRow
            key={i}
            slot={slot}
            scenes={scenes}
            resources={resources}
            sunset={sunset}
            sunsetTaken={hasSunset}
            onChange={(s) => setSlot(i, s)}
            onRemove={() => onChange({ ...schedule, slots: schedule.slots.filter((_, j) => j !== i) })}
          />
        ))}
      </div>
      <button
        type="button"
        className="link-button"
        onClick={() => onChange({ ...schedule, slots: [...schedule.slots, { kind: 'time', time: nextTime(schedule.slots, sunset), sceneId: scenes[0]?.id ?? '' }] })}
      >
        + Add time slot
      </button>
    </div>
  )
}

export function SmartSceneEditor({ original, onClose }: { original: Resource; onClose: () => void }) {
  const { resources } = useHue()
  const [d, setD] = useState<SmartDraft>(() => draftFromSmartScene(original))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sunset = sunsetToday(resources)
  const scenes = scenesFor(original.group?.rid, resources).sort((a, b) => nameOf(a).localeCompare(nameOf(b)))
  const usedDays = new Set(d.schedules.flatMap((s) => s.days))
  const freeDays = DAYS.filter((day) => !usedDays.has(day))

  const setSchedule = (key: number, next: Schedule | null): void =>
    setD((cur) => ({ ...cur, schedules: next ? cur.schedules.map((s) => (s.key === key ? next : s)) : cur.schedules.filter((s) => s.key !== key) }))

  const save = async (): Promise<void> => {
    const problem = validateSmart(d, resources)
    if (problem) return setError(problem)
    setSaving(true)
    setError(null)
    try {
      await window.hue.send('PUT', 'smart_scene', original.id, toSmartBody(d, original, sunset))
      onClose()
    } catch (err) {
      setError((err as Error).message)
      setSaving(false)
    }
  }

  const fadeOptions = FADE_OPTIONS.some((o) => o.ms === d.transitionMs) ? FADE_OPTIONS : [...FADE_OPTIONS, { ms: d.transitionMs, label: fadeLabel(d.transitionMs) }]

  return (
    <Modal
      title="Edit smart scene"
      onClose={onClose}
      footer={
        <>
          {error && <span className="form-error">{error}</span>}
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary" disabled={saving} onClick={save}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <p className="muted">
        Switches between scenes in {groupName(resources.get(original.group?.rid))} through the day. Each time slot runs until the next one starts; after the last
        slot, it carries on past midnight. A sunset slot moves with the seasons.
      </p>

      <div className="field-row">
        <div className="field">
          <span>Name</span>
          <input value={d.name} maxLength={32} onChange={(e) => setD({ ...d, name: e.target.value })} />
        </div>
        <div className="field">
          <span>Fade between scenes</span>
          <select value={d.transitionMs} onChange={(e) => setD({ ...d, transitionMs: Number(e.target.value) })}>
            {fadeOptions.map((o) => (
              <option key={o.ms} value={o.ms}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {d.schedules.map((s) => (
        <ScheduleCard
          key={s.key}
          schedule={s}
          scenes={scenes}
          resources={resources}
          sunset={sunset}
          canRemove={d.schedules.length > 1}
          onChange={(next) => setSchedule(s.key, next)}
          onRemove={() => setSchedule(s.key, null)}
        />
      ))}

      {freeDays.length > 0 && (
        <button type="button" className="link-button" onClick={() => setD({ ...d, schedules: [...d.schedules, emptySchedule([...freeDays])] })}>
          + Add a different schedule for {freeDays.length === 7 ? 'every day' : freeDays.map((day) => day.slice(0, 3)).join(', ')}
        </button>
      )}
    </Modal>
  )
}
