import { useEffect, useRef, useState } from 'react'
import { configFor, parseConfig, PRESS_LABEL, pressOfKind, toConfig, validate, type AccessoryDraft, type ButtonDraft, type Press, type RotaryDraft } from '../accessories'
import { sceneGroups } from '../scenes'
import { byType, groupName, nameOf, scenesFor, useHue } from '../store'
import type { Ref, Resource } from '../types'

type Resources = Map<string, Resource>
type Selection = { type: 'button' | 'rotary'; id: string }

const PRESS_KINDS: Press['kind'][] = ['scene', 'cycle', 'time', 'all_off', 'home_off', 'do_nothing']

function GroupSelect({ value, raw, resources, onChange }: { value: Ref | null; raw?: unknown; resources: Resources; onChange: (g: Ref) => void }) {
  return (
    <select
      value={value?.rid ?? ''}
      onChange={(e) => {
        const g = resources.get(e.target.value)
        if (g) onChange({ rid: g.id, rtype: g.type })
      }}
    >
      {!value && <option value="">{raw ? 'Several groups (set in Hue app)' : 'Choose…'}</option>}
      {sceneGroups(resources).map((g) => (
        <option key={g.id} value={g.id}>
          {groupName(g)}
        </option>
      ))}
    </select>
  )
}

function SceneSelect({ value, groupId, resources, onChange }: { value: Ref | null; groupId?: string; resources: Resources; onChange: (r: Ref | null) => void }) {
  const scenes = groupId ? scenesFor(groupId, resources) : []
  const smart = groupId ? scenesFor(groupId, resources, 'smart_scene') : []
  // A scene from another group (allowed by the bridge) still needs to show up as selected.
  const foreign = value && !scenes.some((s) => s.id === value.rid) && !smart.some((s) => s.id === value.rid) ? resources.get(value.rid) : undefined
  return (
    <select
      value={value ? `${value.rtype}:${value.rid}` : ''}
      onChange={(e) => {
        const [rtype, rid] = e.target.value.split(':')
        onChange(rid ? { rid, rtype } : null)
      }}
    >
      <option value="">Choose a scene…</option>
      {foreign && (
        <option value={`${value!.rtype}:${value!.rid}`}>
          {nameOf(foreign)} ({groupName(resources.get(foreign.group?.rid))})
        </option>
      )}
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

function PressEditor({ title, press, groupId, allowNone, resources, onChange }: { title: string; press: Press; groupId?: string; allowNone?: boolean; resources: Resources; onChange: (p: Press) => void }) {
  const kinds = [...PRESS_KINDS, ...(allowNone ? (['none'] as const) : []), ...(press.kind === 'custom' ? (['custom'] as const) : [])]
  const sceneSelect = (value: Ref | null, set: (r: Ref | null) => void) => <SceneSelect value={value} groupId={groupId} resources={resources} onChange={set} />
  return (
    <div className="press-editor">
      <div className="field">
        <span>{title}</span>
        <select value={press.kind} onChange={(e) => onChange(pressOfKind(e.target.value as Press['kind'], press))}>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {PRESS_LABEL[k]}
            </option>
          ))}
        </select>
      </div>

      {press.kind === 'scene' && sceneSelect(press.scene, (scene) => onChange({ ...press, scene }))}

      {press.kind === 'cycle' && (
        <div className="slot-list">
          {press.scenes.map((s, i) => (
            <div key={i} className="slot">
              <span className="slot-label">{i + 1}</span>
              {sceneSelect(s, (scene) => onChange({ ...press, scenes: press.scenes.map((x, j) => (j === i ? scene : x)) }))}
              <button type="button" className="icon-button" aria-label="Remove" disabled={press.scenes.length <= 2} onClick={() => onChange({ ...press, scenes: press.scenes.filter((_, j) => j !== i) })}>
                ×
              </button>
            </div>
          ))}
          {press.scenes.length < 6 && (
            <button type="button" className="link-button" onClick={() => onChange({ ...press, scenes: [...press.scenes, null] })}>
              + Add scene
            </button>
          )}
          <p className="muted small">Each press moves to the next scene.</p>
        </div>
      )}

      {press.kind === 'time' && (
        <div className="slot-list">
          {press.slots.map((slot, i) => (
            <div key={i} className="slot">
              <input type="time" value={slot.time} onChange={(e) => onChange({ ...press, slots: press.slots.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)) })} />
              {sceneSelect(slot.scene, (scene) => onChange({ ...press, slots: press.slots.map((x, j) => (j === i ? { ...x, scene } : x)) }))}
              <button type="button" className="icon-button" aria-label="Remove" disabled={press.slots.length <= 1} onClick={() => onChange({ ...press, slots: press.slots.filter((_, j) => j !== i) })}>
                ×
              </button>
            </div>
          ))}
          {press.slots.length < 6 && (
            <button type="button" className="link-button" onClick={() => onChange({ ...press, slots: [...press.slots, { time: '12:00', scene: null }] })}>
              + Add time slot
            </button>
          )}
          <p className="muted small">Each press recalls the scene for the current time of day.</p>
        </div>
      )}

      {'withOff' in press && (
        <label className="checkbox">
          <input type="checkbox" checked={press.withOff} onChange={(e) => onChange({ ...press, withOff: e.target.checked })} />
          Pressing again while on turns the lights off
        </label>
      )}
      {press.kind === 'custom' && <p className="muted small">Set up in the Hue app in a way this editor doesn't show. It's kept as is unless you change it.</p>}
    </div>
  )
}

function sceneName(ref: Ref | null, resources: Resources): string {
  return ref ? nameOf(resources.get(ref.rid)) : '…'
}

function describePress(p: Press, resources: Resources): string {
  switch (p.kind) {
    case 'scene':
      return sceneName(p.scene, resources)
    case 'cycle':
      return `Cycle: ${p.scenes.map((s) => sceneName(s, resources)).join(' → ')}`
    case 'time':
      return `By time: ${p.slots.map((s) => sceneName(s.scene, resources)).join(', ')}`
    default:
      return PRESS_LABEL[p.kind]
  }
}

/** Remembers the last report time of a control and flashes when a new one arrives. */
function usePressFlash(updated: string | undefined): boolean {
  const first = useRef(updated)
  const [flash, setFlash] = useState(false)
  useEffect(() => {
    if (!updated || updated === first.current) return
    first.current = updated
    setFlash(true)
    const t = window.setTimeout(() => setFlash(false), 700)
    return () => window.clearTimeout(t)
  }, [updated])
  return flash
}

function ControlButton({ button, selected, resources, onSelect }: { button: ButtonDraft; selected: boolean; resources: Resources; onSelect: () => void }) {
  const flash = usePressFlash(resources.get(button.id)?.button?.button_report?.updated)
  return (
    <button type="button" className={`dial-button ${selected ? 'is-selected' : ''} ${flash ? 'is-pressed' : ''}`} aria-label={`Button ${button.controlId}`} onClick={onSelect}>
      <span className="dial-dots">
        {Array.from({ length: button.controlId }, (_, i) => (
          <i key={i} />
        ))}
      </span>
    </button>
  )
}

function DialRing({ rotary, selected, resources, onSelect }: { rotary: RotaryDraft; selected: boolean; resources: Resources; onSelect: () => void }) {
  const flash = usePressFlash(resources.get(rotary.id)?.relative_rotary?.rotary_report?.updated)
  return <button type="button" className={`dial-ring ${selected ? 'is-selected' : ''} ${flash ? 'is-pressed' : ''}`} aria-label="Dial" onClick={onSelect} />
}

function DeviceEditor({ device, instance, resources }: { device: Resource; instance: Resource; resources: Resources }) {
  const [loaded, setLoaded] = useState(() => ({ id: instance.id, config: instance.configuration }))
  const [draft, setDraft] = useState<AccessoryDraft>(() => parseConfig(instance.configuration, resources))
  const [selected, setSelected] = useState<Selection>(() => (draft.buttons[0] ? { type: 'button', id: draft.buttons[0].id } : { type: 'rotary', id: draft.rotaries[0]?.id }))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const dirty = JSON.stringify(toConfig(draft, loaded.config)) !== JSON.stringify(loaded.config)
  const remote = JSON.stringify(instance.configuration)
  const changedElsewhere = instance.id !== loaded.id || remote !== JSON.stringify(loaded.config)

  const loadLatest = (): void => {
    setLoaded({ id: instance.id, config: instance.configuration })
    setDraft(parseConfig(instance.configuration, resources))
    setError(null)
  }

  // Follow changes made elsewhere (e.g. the Hue app) unless that would discard unsaved edits.
  useEffect(() => {
    if (changedElsewhere && !dirty) loadLatest()
  }, [instance.id, remote])
  const updateButton = (b: ButtonDraft): void => setDraft((d) => ({ ...d, buttons: d.buttons.map((x) => (x.id === b.id ? b : x)) }))
  const updateRotary = (r: RotaryDraft): void => setDraft((d) => ({ ...d, rotaries: d.rotaries.map((x) => (x.id === r.id ? r : x)) }))

  const save = async (): Promise<void> => {
    const problem = validate(draft)
    if (problem) return setError(problem)
    setSaving(true)
    setError(null)
    try {
      const configuration = toConfig(draft, loaded.config)
      await window.hue.send('PUT', 'behavior_instance', instance.id, { configuration })
      setLoaded({ id: instance.id, config: configuration })
      setSaved(true)
      window.setTimeout(() => setSaved(false), 2500)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const button = selected.type === 'button' ? draft.buttons.find((b) => b.id === selected.id) : undefined
  const rotary = selected.type === 'rotary' ? draft.rotaries.find((r) => r.id === selected.id) : undefined
  const isTapDial = device.product_data?.model_id === 'RDM002'

  return (
    <div className="device-editor">
      <div className="device-visual">
        {isTapDial ? (
          <div className="tap-dial">
            {draft.rotaries[0] && <DialRing rotary={draft.rotaries[0]} selected={selected.type === 'rotary'} resources={resources} onSelect={() => setSelected({ type: 'rotary', id: draft.rotaries[0].id })} />}
            <div className="tap-dial-face">
              {draft.buttons.map((b) => (
                <ControlButton key={b.id} button={b} selected={selected.id === b.id} resources={resources} onSelect={() => setSelected({ type: 'button', id: b.id })} />
              ))}
            </div>
          </div>
        ) : null}
        <div className="control-list">
          {draft.buttons.map((b) => (
            <button key={b.id} type="button" className={`control-row ${selected.id === b.id ? 'is-active' : ''}`} onClick={() => setSelected({ type: 'button', id: b.id })}>
              <strong>Button {b.controlId}</strong>
              <span className="muted small">{describePress(b.short, resources)}</span>
            </button>
          ))}
          {draft.rotaries.map((r) => (
            <button key={r.id} type="button" className={`control-row ${selected.id === r.id ? 'is-active' : ''}`} onClick={() => setSelected({ type: 'rotary', id: r.id })}>
              <strong>Dial</strong>
              <span className="muted small">Dims {r.where ? groupName(resources.get(r.where.rid)) : 'several groups'}</span>
            </button>
          ))}
        </div>
        <p className="muted small">Press a button on the real switch and it lights up here.</p>
      </div>

      <div className="control-editor">
        {button && (
          <>
            <h2>Button {button.controlId}</h2>
            <div className="field">
              <span>Controls</span>
              <GroupSelect value={button.where} raw={button.rawWhere} resources={resources} onChange={(where) => updateButton({ ...button, where, rawWhere: undefined })} />
            </div>
            <PressEditor title="When pressed" press={button.short} groupId={button.where?.rid} resources={resources} onChange={(short) => updateButton({ ...button, short })} />
            <PressEditor title="When held" press={button.long} groupId={button.where?.rid} allowNone resources={resources} onChange={(long) => updateButton({ ...button, long })} />
          </>
        )}
        {rotary && (
          <>
            <h2>Dial</h2>
            <div className="field">
              <span>Dims</span>
              <GroupSelect value={rotary.where} raw={rotary.rawWhere} resources={resources} onChange={(where) => updateRotary({ ...rotary, where, rawWhere: undefined })} />
            </div>
            <div className="field">
              <span>Turning up from off</span>
              <select
                value={rotary.dimOn.kind}
                onChange={(e) => updateRotary({ ...rotary, dimOn: e.target.value === 'scene' ? { kind: 'scene', scene: null } : e.target.value === 'last_on' ? { kind: 'last_on' } : rotary.dimOn })}
              >
                <option value="last_on">Restores how the lights were</option>
                <option value="scene">Recalls a scene</option>
                {rotary.dimOn.kind === 'custom' && <option value="custom">Custom (set in Hue app)</option>}
              </select>
              {rotary.dimOn.kind === 'scene' && (
                <SceneSelect value={rotary.dimOn.scene} groupId={rotary.where?.rid} resources={resources} onChange={(scene) => updateRotary({ ...rotary, dimOn: { kind: 'scene', scene } })} />
              )}
            </div>
            <p className="muted small">Turning the dial all the way down always turns the lights off.</p>
          </>
        )}

        <footer className="control-footer">
          {changedElsewhere && dirty && (
            <span className="form-error">
              Changed elsewhere since you started editing.{' '}
              <button type="button" className="link-button" onClick={loadLatest}>
                Load latest
              </button>
            </span>
          )}
          {error && <span className="form-error">{error}</span>}
          {saved && !dirty && <span className="muted">Saved to the bridge</span>}
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={() => {
              setDraft(parseConfig(loaded.config, resources))
              setError(null)
            }}
          >
            Discard changes
          </button>
          <button type="button" className="primary" disabled={!dirty || saving} onClick={save}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </footer>
      </div>
    </div>
  )
}

function battery(device: Resource, resources: Resources): number | undefined {
  const svc = device.services?.find((s: Ref) => s.rtype === 'device_power')
  return svc ? resources.get(svc.rid)?.power_state?.battery_level : undefined
}

export function AccessoriesView() {
  const { resources } = useHue()
  const devices = byType(resources, 'device').filter((d) => d.services?.some((s: Ref) => s.rtype === 'button' || s.rtype === 'relative_rotary'))
  const [deviceId, setDeviceId] = useState<string | null>(null)
  const device = resources.get(deviceId ?? '') ?? devices[0]

  return (
    <div className="view">
      <header className="view-header">
        <h1>Accessories</h1>
      </header>
      {devices.length === 0 && <p className="muted">No switches or dials are connected to this bridge.</p>}
      {devices.length > 1 && (
        <div className="chip-row device-tabs">
          {devices.map((d) => (
            <button key={d.id} type="button" className={`chip ${d.id === device?.id ? 'is-active' : ''}`} onClick={() => setDeviceId(d.id)}>
              {nameOf(d)}
            </button>
          ))}
        </div>
      )}
      {device && (
        <section className="group">
          <div className="group-header">
            <div>
              <h2>{nameOf(device)}</h2>
              <span className="muted">
                {device.product_data?.product_name}
                {battery(device, resources) !== undefined && ` · battery ${battery(device, resources)}%`}
              </span>
            </div>
          </div>
          {(() => {
            const instance = configFor(device, resources)
            if (!instance) return <p className="muted">This accessory hasn't been set up yet. Set it up once in the Hue app, then customize it here.</p>
            return <DeviceEditor key={device.id} device={device} instance={instance} resources={resources} />
          })()}
        </section>
      )}
    </div>
  )
}

