import { css, mirekToRgb, xyToRgb, type RGB, type XY } from './color'
import { groupName, lightsIn, nameOf } from './store'
import type { Ref, Resource } from './types'

type Resources = Map<string, Resource>

/** One light's part of a scene, in a shape the editor can work with. */
export interface LightAction {
  on: boolean
  brightness: number
  mode: 'color' | 'white' | 'none'
  xy?: XY
  mirek?: number
}

export function actionFromLight(light: Resource): LightAction {
  const ct = light.color_temperature
  const mode = ct?.mirek_valid && ct.mirek ? 'white' : light.color ? 'color' : ct ? 'white' : 'none'
  return {
    on: !!light.on?.on,
    brightness: Math.round(light.dimming?.brightness ?? 100),
    mode,
    xy: light.color?.xy,
    mirek: ct?.mirek ?? 366
  }
}

export function actionFromScene(action: Record<string, any>, light?: Resource): LightAction {
  const fallback = light ? actionFromLight(light) : { on: true, brightness: 100, mode: 'none' as const }
  const mode = action.color_temperature?.mirek ? 'white' : action.color?.xy ? 'color' : fallback.mode
  return {
    on: action.on?.on ?? true,
    brightness: Math.round(action.dimming?.brightness ?? fallback.brightness),
    mode,
    xy: action.color?.xy ?? fallback.xy,
    mirek: action.color_temperature?.mirek ?? fallback.mirek
  }
}

/** The body the bridge expects for a light, both in scene actions and for live preview. */
export function toApiAction(a: LightAction): Record<string, unknown> {
  if (!a.on) return { on: { on: false } }
  const body: Record<string, unknown> = { on: { on: true }, dimming: { brightness: a.brightness } }
  if (a.mode === 'color' && a.xy) body.color = { xy: a.xy }
  if (a.mode === 'white' && a.mirek) body.color_temperature = { mirek: a.mirek }
  return body
}

export function actionRgb(a: LightAction): RGB | null {
  if (!a.on) return null
  if (a.mode === 'color' && a.xy) return xyToRgb(a.xy)
  if (a.mode === 'white' && a.mirek) return mirekToRgb(a.mirek)
  return [255, 230, 200]
}

/** Up to four colors from a scene, for its swatch. */
export function sceneColors(scene: Resource): RGB[] {
  const colors: RGB[] = []
  for (const { action } of scene.actions ?? []) {
    if (action?.on?.on === false) continue
    if (action?.color?.xy) colors.push(xyToRgb(action.color.xy))
    else if (action?.color_temperature?.mirek) colors.push(mirekToRgb(action.color_temperature.mirek))
  }
  return colors.slice(0, 4)
}

/** CSS background previewing a scene's colors (solid for one color, a gradient for several). */
export function sceneSwatch(scene: Resource | undefined): string | undefined {
  const colors = scene ? sceneColors(scene).map((c) => css(c)) : []
  if (!colors.length) return undefined
  return colors.length === 1 ? colors[0] : `linear-gradient(110deg, ${colors.join(', ')})`
}

export const sceneGroups = (resources: Resources): Resource[] => {
  const of = (type: string): Resource[] => [...resources.values()].filter((r) => r.type === type).sort((a, b) => nameOf(a).localeCompare(nameOf(b)))
  return [...of('room'), ...of('zone'), ...of('bridge_home')]
}

/** Automations and switch configs that recall this scene; deleting it would break them. */
export function sceneUsers(sceneId: string, resources: Resources): Resource[] {
  return [...resources.values()].filter((r) => r.type === 'behavior_instance' && JSON.stringify(r.configuration ?? {}).includes(sceneId))
}

export interface SceneProblem {
  scene: Resource
  kind: 'missing_lights' | 'empty' | 'duplicate'
  detail: string
}

/** Things worth cleaning up: actions for deleted lights, scenes with nothing in them, exact copies. */
export function findProblems(resources: Resources): SceneProblem[] {
  const problems: SceneProblem[] = []
  const seen = new Map<string, Resource>()
  const scenes = [...resources.values()].filter((r) => r.type === 'scene')
  for (const scene of scenes) {
    const actions: { target: Ref }[] = scene.actions ?? []
    const missing = actions.filter((a) => !resources.has(a.target.rid)).length
    const where = groupName(resources.get(scene.group?.rid))
    if (!actions.length || missing === actions.length) {
      problems.push({ scene, kind: 'empty', detail: `"${nameOf(scene)}" in ${where} doesn't control any existing lights.` })
      continue
    }
    if (missing) {
      problems.push({ scene, kind: 'missing_lights', detail: `"${nameOf(scene)}" in ${where} refers to ${missing} light${missing > 1 ? 's' : ''} that no longer exist.` })
    }
    const key = `${scene.group?.rid}|${nameOf(scene).toLowerCase()}|${JSON.stringify([...actions].sort((a, b) => a.target.rid.localeCompare(b.target.rid)))}`
    const original = seen.get(key)
    if (original) problems.push({ scene, kind: 'duplicate', detail: `"${nameOf(scene)}" in ${where} is an exact copy of another scene.` })
    else seen.set(key, scene)
  }
  return problems
}

/** Lights a new scene in this group would include, captured as they are right now. */
export function captureGroup(group: Resource, resources: Resources): Map<string, LightAction> {
  return new Map(lightsIn(group, resources).map((l) => [l.id, actionFromLight(l)]))
}
