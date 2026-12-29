import { useState } from 'react'
import { DAYS, KIND_HINT, KIND_LABEL, SCRIPT_IDS, toConfig, validate, type Draft } from '../automations'
import { byType, nameOf, scenesFor, useHue } from '../store'
import type { Ref, Resource } from '../types'
import { Modal, Slider, Toggle } from './controls'

const FADE_OPTIONS = [5, 10, 15, 20, 30, 45, 60]
const AUTO_OFF_OPTIONS: (number | null)[] = [null, 30, 60, 120, 180]

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="field">
      <span>{label}</span>
      {children}
      {hint && <small className="muted">{hint}</small>}
    </div>
  )
}

function Choice<T extends string | number | null>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button key={String(o.value)} type="button" className={value === o.value ? 'is-active' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

function SceneSelect({ group, value, resources, onChange }: { group: Ref; value: Ref | null; resources: Map<string, Resource>; onChange: (r: Ref | null) => void }) {
  const scenes = scenesFor(group.rid, resources)
  const smart = scenesFor(group.rid, resources, 'smart_scene')
  return (
    <select
      value={value ? `${value.rtype}:${value.rid}` : ''}
      onChange={(e) => {
        const [rtype, rid] = e.target.value.split(':')
        onChange(rid ? { rid, rtype } : null)
      }}
    >
      <option value="">Choose a scene…</option>
      {smart.length > 0 && (
        <optgroup label="Smart scenes">
          {smart.map((s) => (
            <option key={s.id} value={`smart_scene:${s.id}`}>
              {nameOf(s)}
            </option>
          ))}
        </optgroup>
      )}
      <optgroup label="Scenes">
        {scenes.map((s) => (
          <option key={s.id} value={`scene:${s.id}`}>
            {nameOf(s)}
          </option>
        ))}
      </optgroup>
    </select>
  )
}

export function AutomationEditor({ initial, original, onClose }: { initial: Draft; original?: Resource; onClose: () => void }) {
  const { resources } = useHue()
  const [d, setD] = useState<Draft>(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const update = (patch: Partial<Draft>): void => setD((cur) => ({ ...cur, ...patch }))
  const groups = [...byType(resources, 'room'), ...byType(resources, 'zone')]
  const isSelected = (id: string): boolean => d.groups.some((g) => g.rid === id)
  const toggleGroup = (g: Resource): void =>
    update({ groups: isSelected(g.id) ? d.groups.filter((x) => x.rid !== g.id) : [...d.groups, { rid: g.id, rtype: g.type }] })
  const toggleDay = (day: string): void => update({ days: d.days.includes(day) ? d.days.filter((x) => x !== day) : [...d.days, day] })

  const save = async (): Promise<void> => {
    const problem = validate(d)
    if (problem) return setError(problem)
    setSaving(true)
    setError(null)
    const body = {
      enabled: d.enabled,
      metadata: { name: d.name.trim() },
      configuration: toConfig(d, original?.configuration)
    }
    try {
      if (original) await window.hue.send('PUT', 'behavior_instance', original.id, body)
      else await window.hue.send('POST', 'behavior_instance', null, { type: 'behavior_instance', script_id: SCRIPT_IDS[d.kind], ...body })
      onClose()
    } catch (err) {
      setError((err as Error).message)
      setSaving(false)
    }
  }

  const usesTime = d.kind !== 'timer'
  const usesScenes = d.kind === 'schedule' || d.kind === 'timer'

  return (
    <Modal
      title={`${original ? 'Edit' : 'New'} ${KIND_LABEL[d.kind].toLowerCase()}`}
      onClose={onClose}
      footer={
        <>
          {error && <span className="form-error">{error}</span>}
          <label className="enabled-toggle">
            <Toggle on={d.enabled} label="Enabled" onChange={(enabled) => update({ enabled })} />
            {d.kind === 'timer' ? 'Start now' : 'Enabled'}
          </label>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary" disabled={saving} onClick={save}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <p className="muted">{KIND_HINT[d.kind]}</p>

      <Field label="Name">
        <input value={d.name} maxLength={32} onChange={(e) => update({ name: e.target.value })} />
      </Field>

      <Field label="Rooms and zones">
        <div className="chip-row">
          {groups.map((g) => (
            <button key={g.id} type="button" className={`chip ${isSelected(g.id) ? 'is-active' : ''}`} onClick={() => toggleGroup(g)}>
              {nameOf(g)}
            </button>
          ))}
        </div>
      </Field>

      {usesScenes && d.groups.length > 0 && (
        <Field label={d.kind === 'timer' ? 'When the timer ends' : 'Scene'}>
          <div className="scene-picks">
            {d.groups.map((g) => (
              <label key={g.rid} className="scene-pick">
                <span>{nameOf(resources.get(g.rid))}</span>
                <SceneSelect group={g} value={d.recalls[g.rid] ?? null} resources={resources} onChange={(r) => update({ recalls: { ...d.recalls, [g.rid]: r } })} />
              </label>
            ))}
          </div>
        </Field>
      )}

      {usesTime && (
        <div className="field-row">
          <Field label={d.kind === 'wake' ? 'Wake-up time' : d.kind === 'sleep' ? 'Start fading at' : 'Start at'} hint={d.kind === 'wake' ? 'Lights reach full brightness at this time.' : undefined}>
            <input type="time" value={d.time} onChange={(e) => update({ time: e.target.value })} />
          </Field>
          {d.kind === 'schedule' && (
            <Field label="End at (optional)">
              <div className="inline-controls">
                <input type="time" value={d.endTime ?? ''} disabled={d.endTime === null} onChange={(e) => update({ endTime: e.target.value })} />
                <Toggle on={d.endTime !== null} label="Use end time" onChange={(v) => update({ endTime: v ? '23:00' : null })} />
              </div>
            </Field>
          )}
        </div>
      )}

      {usesTime && (
        <Field label="Repeat" hint={d.kind === 'schedule' && !d.days.length ? 'Runs once.' : undefined}>
          <div className="chip-row">
            {DAYS.map((day) => (
              <button key={day} type="button" className={`chip day ${d.days.includes(day) ? 'is-active' : ''}`} onClick={() => toggleDay(day)}>
                {day.slice(0, 3)}
              </button>
            ))}
          </div>
        </Field>
      )}

      {(d.kind === 'wake' || d.kind === 'sleep') && (
        <>
          <div className="field-row">
            <Field label={d.kind === 'wake' ? 'Fade in over' : 'Fade out over'}>
              <select value={d.fadeMinutes} onChange={(e) => update({ fadeMinutes: Number(e.target.value) })}>
                {FADE_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m} minutes
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Style">
              <Choice
                value={d.style}
                onChange={(style) => update({ style })}
                options={d.kind === 'wake' ? [{ value: 'sunrise', label: 'Sunrise colors' }, { value: 'basic', label: 'Plain fade' }] : [{ value: 'sunset', label: 'Sunset colors' }, { value: 'basic', label: 'Plain fade' }]}
              />
            </Field>
          </div>
          {d.kind === 'wake' ? (
            <div className="field-row">
              <Field label={`End brightness · ${d.endBrightness}%`}>
                <Slider label="End brightness" value={d.endBrightness} onChange={(endBrightness) => update({ endBrightness })} />
              </Field>
              <Field label="Then turn off after">
                <select value={d.autoOffMinutes ?? ''} onChange={(e) => update({ autoOffMinutes: e.target.value ? Number(e.target.value) : null })}>
                  {AUTO_OFF_OPTIONS.map((m) => (
                    <option key={String(m)} value={m ?? ''}>
                      {m === null ? 'Keep on' : m < 60 ? `${m} minutes` : `${m / 60} hour${m > 60 ? 's' : ''}`}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          ) : (
            <Field label="End with">
              <Choice value={d.endState} onChange={(endState) => update({ endState })} options={[{ value: 'turn_off', label: 'Lights off' }, { value: 'nightlight', label: 'Nightlight' }]} />
            </Field>
          )}
        </>
      )}

      {d.kind === 'timer' && (
        <Field label="Duration (minutes)">
          <input type="number" min={1} max={1440} value={d.durationMinutes} onChange={(e) => update({ durationMinutes: Number(e.target.value) })} />
        </Field>
      )}
    </Modal>
  )
}
