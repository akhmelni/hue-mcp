import { useState } from 'react'
import { describe, draftFrom, KIND_HINT, KIND_LABEL, kindOf, newDraft, type Draft, type Kind } from '../automations'
import { byType, nameOf, store, useHue } from '../store'
import type { Resource } from '../types'
import { AutomationEditor } from './AutomationEditor'
import { Toggle } from './controls'

const KINDS: Kind[] = ['wake', 'sleep', 'schedule', 'timer']

function confirmDelete(instance: Resource): void {
  if (window.confirm(`Delete "${nameOf(instance)}"? This removes it from the bridge and the Hue app.`)) {
    void store.send('DELETE', 'behavior_instance', instance.id).catch(() => undefined)
  }
}

function scriptName(instance: Resource, resources: Map<string, Resource>): string {
  return nameOf(resources.get(instance.script_id))
}

export function AutomationsView() {
  const { resources } = useHue()
  const [editing, setEditing] = useState<{ draft: Draft; original?: Resource } | null>(null)
  const [details, setDetails] = useState<string | null>(null)
  const instances = byType(resources, 'behavior_instance')
  const routines = instances.filter((i) => kindOf(i))
  const others = instances.filter((i) => !kindOf(i))
  const setEnabled = (i: Resource, enabled: boolean): void => {
    void store.send('PUT', 'behavior_instance', i.id, { enabled }).catch(() => undefined)
  }

  return (
    <div className="view">
      <header className="view-header">
        <h1>Automations</h1>
      </header>

      <div className="new-grid">
        {KINDS.map((k) => (
          <button key={k} type="button" className="new-card" onClick={() => setEditing({ draft: newDraft(k) })}>
            <strong>+ {KIND_LABEL[k]}</strong>
            <span className="muted small">{KIND_HINT[k]}</span>
          </button>
        ))}
      </div>

      <h3 className="section-label">Routines</h3>
      {routines.length === 0 && <p className="muted empty">No routines yet. Create one above; it runs on the bridge, even when this app is closed.</p>}
      <div className="automation-list">
        {routines.map((i) => (
          <div key={i.id} className={`automation ${i.enabled ? '' : 'is-disabled'}`}>
            <div className="automation-main">
              <div className="automation-title">
                <strong>{nameOf(i)}</strong>
                <span className="badge">{KIND_LABEL[kindOf(i)!]}</span>
                {i.status === 'errored' && <span className="badge danger">Error</span>}
              </div>
              <span className="muted">{describe(i, resources)}</span>
            </div>
            <div className="automation-actions">
              <button type="button" onClick={() => setEditing({ draft: draftFrom(i), original: i })}>
                Edit
              </button>
              <button type="button" className="danger-text" onClick={() => confirmDelete(i)}>
                Delete
              </button>
              <Toggle on={!!i.enabled} label={`${i.enabled ? 'Disable' : 'Enable'} ${nameOf(i)}`} onChange={(v) => setEnabled(i, v)} />
            </div>
          </div>
        ))}
      </div>

      {others.length > 0 && (
        <>
          <h3 className="section-label">Accessories and other automations</h3>
          <div className="automation-list">
            {others.map((i) => (
              <div key={i.id} className={`automation ${i.enabled ? '' : 'is-disabled'}`}>
                <div className="automation-main">
                  <div className="automation-title">
                    <strong>{nameOf(i)}</strong>
                    <span className="badge">{scriptName(i, resources)}</span>
                  </div>
                  <span className="muted">Edit switches and dials on the Accessories screen.</span>
                  {details === i.id && <pre className="json">{JSON.stringify(i.configuration, null, 2)}</pre>}
                </div>
                <div className="automation-actions">
                  <button type="button" onClick={() => setDetails(details === i.id ? null : i.id)}>
                    {details === i.id ? 'Hide details' : 'Details'}
                  </button>
                  <Toggle on={!!i.enabled} label={`${i.enabled ? 'Disable' : 'Enable'} ${nameOf(i)}`} onChange={(v) => setEnabled(i, v)} />
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {editing && <AutomationEditor initial={editing.draft} original={editing.original} onClose={() => setEditing(null)} />}
    </div>
  )
}
