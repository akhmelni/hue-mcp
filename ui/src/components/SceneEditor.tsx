import { useState } from 'react'
import { css, mirekToRgb } from '../color'
import { actionFromLight, actionFromScene, actionRgb, captureGroup, sceneGroups, toApiAction, type LightAction } from '../scenes'
import { groupName, lightsIn, nameOf, store, useHue } from '../store'
import type { Resource } from '../types'
import { ColorWheel } from './ColorWheel'
import { Modal, Slider, Toggle } from './controls'

interface Row {
  include: boolean
  action: LightAction
}

type Resources = Map<string, Resource>

function rowsForNew(group: Resource, resources: Resources): Map<string, Row> {
  return new Map([...captureGroup(group, resources)].map(([id, action]) => [id, { include: true, action }]))
}

function rowsForScene(scene: Resource, group: Resource | undefined, resources: Resources): Map<string, Row> {
  const rows = new Map<string, Row>()
  for (const { target, action } of scene.actions ?? []) {
    const light = resources.get(target.rid)
    if (light) rows.set(light.id, { include: true, action: actionFromScene(action, light) })
  }
  // The bridge requires a scene to cover every light in its group, so fill in any it lacks.
  for (const light of group ? lightsIn(group, resources) : []) {
    if (!rows.has(light.id)) rows.set(light.id, { include: true, action: actionFromLight(light) })
  }
  return rows
}

function LightRow({ light, row, expanded, onExpand, onChange }: { light: Resource; row: Row; expanded: boolean; onExpand: () => void; onChange: (row: Row) => void }) {
  const a = row.action
  const rgb = actionRgb(a)
  const ct = light.color_temperature
  const setAction = (patch: Partial<LightAction>): void => onChange({ ...row, action: { ...a, ...patch } })
  const canColor = !!light.color
  const canWhite = !!ct
  return (
    <div className={`scene-light ${row.include ? '' : 'is-excluded'}`}>
      <div className="scene-light-row">
        <span className="scene-light-name">{nameOf(light)}</span>
        <Toggle on={a.on} label={`${nameOf(light)} on in scene`} disabled={!row.include} onChange={(on) => setAction({ on })} />
        <div className="scene-light-slider">
          <Slider label={`${nameOf(light)} brightness`} value={a.brightness} disabled={!row.include || !a.on} onChange={(brightness) => setAction({ brightness })} />
        </div>
        <button
          type="button"
          className="swatch-button"
          aria-label={`Edit ${nameOf(light)} color`}
          aria-expanded={expanded}
          disabled={!row.include || !a.on || (!canColor && !canWhite)}
          style={{ background: rgb ? css(rgb) : undefined }}
          onClick={onExpand}
        />
      </div>
      {expanded && row.include && a.on && (
        <div className="scene-light-detail">
          {canColor && canWhite && (
            <div className="segmented">
              <button type="button" className={a.mode === 'color' ? 'is-active' : ''} onClick={() => setAction({ mode: 'color', xy: a.xy ?? { x: 0.45, y: 0.41 } })}>
                Color
              </button>
              <button type="button" className={a.mode === 'white' ? 'is-active' : ''} onClick={() => setAction({ mode: 'white', mirek: a.mirek ?? 366 })}>
                White
              </button>
            </div>
          )}
          {a.mode === 'color' && canColor && <ColorWheel size={180} xy={a.xy ?? { x: 0.45, y: 0.41 }} onChange={(xy) => setAction({ xy })} />}
          {a.mode === 'white' && canWhite && (
            <div className="scene-ct">
              <Slider
                label="Color temperature"
                min={ct.mirek_schema?.mirek_minimum ?? 153}
                max={ct.mirek_schema?.mirek_maximum ?? 500}
                value={a.mirek ?? 366}
                track={`linear-gradient(90deg, ${css(mirekToRgb(153))}, ${css(mirekToRgb(326))}, ${css(mirekToRgb(500))})`}
                onChange={(mirek) => setAction({ mirek })}
              />
              <div className="range-labels">
                <span>Cool</span>
                <span>Warm</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function SceneEditor({ original, onClose }: { original?: Resource; onClose: () => void }) {
  const { resources } = useHue()
  const groups = sceneGroups(resources)
  const [groupId, setGroupId] = useState(original?.group?.rid ?? groups[0]?.id ?? '')
  const group = resources.get(groupId)
  const [name, setName] = useState(original ? nameOf(original) : '')
  const [rows, setRows] = useState<Map<string, Row>>(() =>
    original ? rowsForScene(original, group, resources) : group ? rowsForNew(group, resources) : new Map()
  )
  const [preview, setPreview] = useState(!original)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const apply = (id: string, row: Row): void => {
    if (row.include) store.control('light', id, toApiAction(row.action))
  }
  const updateRow = (id: string, row: Row): void => {
    setRows((cur) => new Map(cur).set(id, row))
    if (preview) apply(id, row)
  }
  const changeGroup = (id: string): void => {
    setGroupId(id)
    const g = resources.get(id)
    setRows(g ? rowsForNew(g, resources) : new Map())
  }
  const recapture = (): void => {
    setRows((cur) => {
      const next = new Map(cur)
      for (const [id, row] of cur) {
        const light = resources.get(id)
        if (light && row.include) next.set(id, { ...row, action: actionFromLight(light) })
      }
      return next
    })
  }

  const save = async (): Promise<void> => {
    const trimmed = name.trim()
    if (!trimmed) return setError('Give the scene a name.')
    const actions = [...rows]
      .filter(([, row]) => row.include)
      .map(([id, row]) => ({ target: { rid: id, rtype: 'light' }, action: toApiAction(row.action) }))
    setSaving(true)
    setError(null)
    try {
      if (original) {
        await window.hue.send('PUT', 'scene', original.id, { metadata: { ...original.metadata, name: trimmed }, actions })
      } else {
        await window.hue.send('POST', 'scene', null, { type: 'scene', metadata: { name: trimmed }, group: { rid: groupId, rtype: group!.type }, actions })
      }
      onClose()
    } catch (err) {
      setError((err as Error).message)
      setSaving(false)
    }
  }

  const lights = [...rows.keys()].map((id) => resources.get(id)).filter(Boolean) as Resource[]

  return (
    <Modal
      title={original ? `Edit ${nameOf(original)}` : 'New scene'}
      onClose={onClose}
      footer={
        <>
          {error && <span className="form-error">{error}</span>}
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary" disabled={saving} onClick={save}>
            {saving ? 'Saving…' : original ? 'Save' : 'Create scene'}
          </button>
        </>
      }
    >
      <div className="field-row">
        <label className="field">
          <span>Name</span>
          <input value={name} maxLength={32} placeholder="Movie night" autoFocus onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>Room or zone</span>
          <select value={groupId} disabled={!!original} onChange={(e) => changeGroup(e.target.value)}>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {groupName(g)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="scene-editor-bar">
        <label className="enabled-toggle">
          <Toggle
            on={preview}
            label="Preview on lights"
            onChange={(v) => {
              setPreview(v)
              if (v) rows.forEach((row, id) => apply(id, row))
            }}
          />
          Preview on lights
        </label>
        <button type="button" onClick={recapture} title="Replace the settings below with what the lights are showing right now">
          Use current light state
        </button>
      </div>

      <div className="scene-lights">
        {lights.length === 0 && <p className="muted">This group has no lights.</p>}
        {lights.map((light) => (
          <LightRow
            key={light.id}
            light={light}
            row={rows.get(light.id)!}
            expanded={expanded === light.id}
            onExpand={() => setExpanded(expanded === light.id ? null : light.id)}
            onChange={(row) => updateRow(light.id, row)}
          />
        ))}
      </div>
      <p className="muted small">
        {original
          ? 'Tip: set the lights how you like them on the Lights screen, then press "Use current light state".'
          : 'Starts from how the lights look right now. Adjust any light, or press "Use current light state" after changing them elsewhere.'}
      </p>
    </Modal>
  )
}
