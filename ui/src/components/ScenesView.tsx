import { useState } from 'react'
import { findProblems, sceneGroups, sceneSwatch, sceneUsers, type SceneProblem } from '../scenes'
import { groupName, nameOf, scenesFor, store, useHue } from '../store'
import type { Resource } from '../types'
import { SceneEditor } from './SceneEditor'
import { SmartSceneEditor } from './SmartSceneEditor'

type Resources = Map<string, Resource>

function deleteScene(scene: Resource, resources: Resources): void {
  const users = sceneUsers(scene.id, resources).map(nameOf)
  const warning = users.length ? `\n\nIt is used by: ${users.join(', ')}. Those will stop recalling it.` : ''
  if (window.confirm(`Delete "${nameOf(scene)}" from ${groupName(resources.get(scene.group.rid))}? This also removes it from the Hue app.${warning}`)) {
    void store.send('DELETE', 'scene', scene.id).catch(() => undefined)
  }
}

function duplicateScene(scene: Resource, resources: Resources): void {
  const actions = (scene.actions ?? []).filter((a: { target: { rid: string } }) => resources.has(a.target.rid))
  const name = `${nameOf(scene)} copy`.slice(0, 32)
  void store.send('POST', 'scene', null, { type: 'scene', metadata: { name }, group: scene.group, actions }).catch(() => undefined)
}

function fixProblem(problem: SceneProblem, resources: Resources): void {
  if (problem.kind === 'missing_lights') {
    const actions = problem.scene.actions.filter((a: { target: { rid: string } }) => resources.has(a.target.rid))
    void store.send('PUT', 'scene', problem.scene.id, { actions }).catch(() => undefined)
  } else {
    deleteScene(problem.scene, resources)
  }
}

function Problems({ resources }: { resources: Resources }) {
  const problems = findProblems(resources)
  if (!problems.length) {
    return <p className="health ok">✓ No problems found: every scene points to lights that exist, and there are no empty scenes or exact duplicates.</p>
  }
  return (
    <div className="health">
      <strong>
        {problems.length} scene{problems.length > 1 ? 's' : ''} could use cleaning up
      </strong>
      {problems.map((p) => (
        <div key={`${p.kind}-${p.scene.id}`} className="health-row">
          <span>{p.detail}</span>
          <button type="button" onClick={() => fixProblem(p, resources)}>
            {p.kind === 'missing_lights' ? 'Remove missing lights' : 'Delete'}
          </button>
        </div>
      ))}
    </div>
  )
}

function SceneCard({ scene, resources, onEdit }: { scene: Resource; resources: Resources; onEdit: () => void }) {
  const active = scene.status?.active && scene.status.active !== 'inactive'
  const users = sceneUsers(scene.id, resources)
  const lightCount = (scene.actions ?? []).length
  return (
    <div className={`scene-card ${active ? 'is-active' : ''}`}>
      <button type="button" className="scene-swatch" style={{ background: sceneSwatch(scene) }} aria-label={`Apply ${nameOf(scene)}`} onClick={() => store.send('PUT', 'scene', scene.id, { recall: { action: 'active' } })}>
        <span>Apply</span>
      </button>
      <div className="scene-card-body">
        <div className="scene-card-title">
          <strong>{nameOf(scene)}</strong>
          {active && <span className="badge on">Active</span>}
        </div>
        <span className="muted small">
          {lightCount} light{lightCount === 1 ? '' : 's'}
          {users.length > 0 && ` · used by ${users.map(nameOf).join(', ')}`}
        </span>
        <div className="scene-card-actions">
          <button type="button" onClick={onEdit}>
            Edit
          </button>
          <button type="button" onClick={() => duplicateScene(scene, resources)}>
            Duplicate
          </button>
          <button type="button" className="danger-text" onClick={() => deleteScene(scene, resources)}>
            Delete
          </button>
        </div>
      </div>
    </div>
  )
}

export function ScenesView() {
  const { resources } = useHue()
  const [editing, setEditing] = useState<{ scene?: Resource } | null>(null)
  const [editingSmart, setEditingSmart] = useState<string | null>(null)
  const smartToEdit = editingSmart ? resources.get(editingSmart) : undefined

  return (
    <div className="view">
      <header className="view-header">
        <h1>Scenes</h1>
        <button type="button" className="primary" onClick={() => setEditing({})}>
          + New scene
        </button>
      </header>

      <Problems resources={resources} />

      {sceneGroups(resources).map((group) => {
        const scenes = scenesFor(group.id, resources)
        const smart = scenesFor(group.id, resources, 'smart_scene')
        if (!scenes.length && !smart.length) return null
        return (
          <section key={group.id}>
            <h3 className="section-label">
              {groupName(group)} · {scenes.length + smart.length}
            </h3>
            <div className="scene-grid">
              {smart.map((s) => (
                <div key={s.id} className={`scene-card ${s.state === 'active' ? 'is-active' : ''}`}>
                  <button
                    type="button"
                    className="scene-swatch smart"
                    aria-label={`${s.state === 'active' ? 'Stop' : 'Start'} ${nameOf(s)}`}
                    onClick={() => store.send('PUT', 'smart_scene', s.id, { recall: { action: s.state === 'active' ? 'deactivate' : 'activate' } })}
                  >
                    <span>{s.state === 'active' ? 'Stop' : 'Start'}</span>
                  </button>
                  <div className="scene-card-body">
                    <div className="scene-card-title">
                      <strong>{nameOf(s)}</strong>
                      <span className="badge">Smart</span>
                      {s.state === 'active' && <span className="badge on">Active</span>}
                    </div>
                    <span className="muted small">
                      {(s.week_timeslots ?? []).reduce((n: number, w: { timeslots?: unknown[] }) => n + (w.timeslots?.length ?? 0), 0)} time slots · switches scenes through the day
                    </span>
                    <div className="scene-card-actions">
                      <button type="button" onClick={() => setEditingSmart(s.id)}>
                        Edit
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              {scenes.map((s) => (
                <SceneCard key={s.id} scene={s} resources={resources} onEdit={() => setEditing({ scene: s })} />
              ))}
            </div>
          </section>
        )
      })}

      {editing && <SceneEditor original={editing.scene} onClose={() => setEditing(null)} />}
      {smartToEdit && <SmartSceneEditor original={smartToEdit} onClose={() => setEditingSmart(null)} />}
    </div>
  )
}
