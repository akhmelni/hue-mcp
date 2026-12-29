// Rules that act on a light sensor's reading: "when the room has been bright for 10 minutes, turn
// these lights off". Ordinary Hue automations can't do this, but the bridge's older rules engine
// (v1 API) can. The Hue app doesn't show these rules; they still run on the bridge by themselves.

import type { HueBridge } from './bridge.ts'
import { indexById, lightsInGroup, nameOf, resolveTarget, type Resource, type State } from './state.ts'

export interface SensorRuleInput {
  name: string
  when: 'bright' | 'dark'
  for_minutes?: number
  /** Local times, "HH:MM". Leave out to run all day. */
  between?: { from: string; to: string }
  /** Lights to switch: names, "room/Name", "zone/Name" or "all". */
  lights: string[]
  turn: 'on' | 'off'
  brightness?: number
  kelvin?: number
  /** Lights whose on/off state decides whether the rule acts. Defaults to `lights`. */
  watch?: string[]
  /** Name of the sensor, needed only when there are several. */
  sensor?: string
  /** False keeps the rule but pauses it. */
  enabled?: boolean
}

/** Hidden light groups this tool makes for its rules start with this, so it only ever cleans up its own. */
const GROUP_PREFIX = 'hue-mcp '
const MAX_NAME = 32
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

const pad = (n: number): string => String(n).padStart(2, '0')
const duration = (minutes: number): string => `PT${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}:00`
export const kelvinToMirek = (kelvin: number): number => Math.min(500, Math.max(153, Math.round(1e6 / kelvin)))
export const lux = (level: number): number => Math.round(10 ** ((level - 1) / 10000))

// ---------- reading ----------

/** Turns a raw v1 rule into readable fields, or null if it isn't one of the shapes made here. */
function decode(raw: any, groupLights: (id: string) => string[] | undefined): Record<string, unknown> | null {
  const out: Record<string, any> = {}
  let watchGroup: string | undefined
  let anyOn: string | undefined
  let reports = false
  for (const c of raw.conditions ?? []) {
    const sensor = /^\/sensors\/(\d+)\/state\/(dark|daylight|lastupdated)$/.exec(c.address)
    const group = /^\/groups\/(\d+)\/state\/any_on$/.exec(c.address)
    if (sensor) {
      out.sensor_v1 = sensor[1]
      const held = /^PT(\d\d):(\d\d):00$/.exec(c.value ?? '')
      if (sensor[2] === 'lastupdated' && c.operator === 'dx') reports = true
      else if (sensor[2] !== 'lastupdated' && c.operator === 'eq' && c.value === 'true') out.when = sensor[2] === 'dark' ? 'dark' : 'bright'
      else if (sensor[2] !== 'lastupdated' && c.operator === 'stable' && held) out.for_minutes = Number(held[1]) * 60 + Number(held[2])
      else return null
    } else if (group && c.operator === 'eq') {
      watchGroup = group[1]
      anyOn = c.value
    } else if (c.address === '/config/localtime' && c.operator === 'in') {
      const window = /^T(\d\d:\d\d):00\/T(\d\d:\d\d):00$/.exec(c.value)
      if (!window) return null
      out.between = { from: window[1], to: window[2] }
    } else return null
  }
  const [action, ...more] = raw.actions ?? []
  const target = /^\/groups\/(\d+)\/action$/.exec(action?.address ?? '')?.[1]
  if (more.length || !target || !out.when || !watchGroup || !reports) return null
  const { on, bri, ct, ...unknown } = action.body
  if (typeof on !== 'boolean' || Object.keys(unknown).length || anyOn !== String(!on)) return null
  const lights = groupLights(target)
  const watch = groupLights(watchGroup)
  if (!lights || !watch) return null
  out.turn = on ? 'on' : 'off'
  if (bri !== undefined) out.brightness = Math.round(bri / 2.54)
  if (ct !== undefined) out.kelvin = Math.round(1e6 / ct)
  return { ...out, for_minutes: out.for_minutes ?? 0, lights, watch }
}

/** Reads sensor rules and light levels as resources, so they can be shown and compared like everything else. */
export async function readSensorRules(bridge: HueBridge, resources: State): Promise<State> {
  let rules: any, groups: any, sensors: any
  try {
    ;[rules, groups, sensors] = await Promise.all([bridge.v1('GET', '/rules'), bridge.v1('GET', '/groups'), bridge.v1('GET', '/sensors')])
  } catch {
    return [] // A bridge without the v1 API simply has no sensor rules.
  }
  const byId = indexById(resources)
  const lightNames = new Map(resources.filter((r) => r.type === 'light').map((r) => [String(r.id_v1).split('/').pop(), nameOf(r, byId)]))
  const groupLights = (id: string): string[] | undefined => {
    const ids: string[] | undefined = id === '0' ? [...(lightNames.keys() as Iterable<string>)] : groups[id]?.lights
    return ids?.map((l) => lightNames.get(l) ?? `light ${l}`).sort()
  }
  const out: State = []
  for (const s of resources.filter((r) => r.type === 'light_level')) {
    const v1Id = String(s.id_v1).split('/').pop()!
    const config = sensors[v1Id]?.config
    if (config?.tholddark === undefined) continue
    out.push({
      id: `light-levels-${v1Id}`,
      type: 'light_levels',
      metadata: { name: nameOf(s, byId) },
      enabled: s.enabled,
      dark_below: config.tholddark,
      bright_from: config.tholddark + config.tholdoffset,
      reading: s.light?.light_level_valid ? s.light.light_level : null,
      raw: { v1Id, lightLevelId: s.id }
    })
  }
  const sensorName = (id: string): string => out.find((l) => l.raw.v1Id === id)?.metadata?.name ?? `sensor ${id}`
  for (const [id, raw] of Object.entries<any>(rules)) {
    const { sensor_v1, ...fields } = (decode(raw, groupLights) ?? { custom: true, conditions: raw.conditions, actions: raw.actions }) as Record<string, any>
    out.push({
      id: `rule-${id}`,
      type: 'sensor_rule',
      metadata: { name: raw.name },
      enabled: raw.status === 'enabled',
      ...(sensor_v1 ? { sensor: sensorName(sensor_v1) } : {}),
      ...fields,
      last_triggered: raw.lasttriggered,
      raw: { v1Id: id }
    })
  }
  return out
}

// ---------- writing ----------

/** A room or zone is used as it is; anything else becomes a list of v1 light ids. */
interface Selection {
  names: string[]
  groupId?: string
  lightIds: string[]
}

function select(specs: string[], state: State): Selection {
  if (!specs.length) throw new Error('Choose at least one light')
  const byId = indexById(state)
  const picked = specs.map((spec) => (spec.toLowerCase() === 'all' ? state.find((r) => r.type === 'bridge_home')! : resolveTarget(spec.includes('/') ? spec : `light/${spec}`, state)))
  const ids = new Set<string>()
  for (const r of picked) {
    if (r.type === 'light') ids.add(r.id)
    else if (['room', 'zone', 'bridge_home'].includes(r.type)) for (const id of lightsInGroup(r, byId)) ids.add(id)
    else throw new Error(`"${r.type}" can't be used in a rule. Use lights, rooms, zones or "all".`)
  }
  if (!ids.size) throw new Error('That selection has no lights in it')
  const lights = [...ids].map((id) => byId.get(id)!)
  const v1 = (r: Resource): string => String(r.id_v1).split('/').pop()!
  return {
    names: lights.map((l) => nameOf(l, byId)).sort(),
    groupId: picked.length === 1 && picked[0].type !== 'light' && picked[0].id_v1 ? v1(picked[0]) : undefined,
    lightIds: lights.map(v1).sort()
  }
}

async function groupFor(bridge: HueBridge, selection: Selection, ruleName: string): Promise<string> {
  if (selection.groupId) return selection.groupId
  const groups = await bridge.v1('GET', '/groups')
  const same = Object.entries<any>(groups).find(([, g]) => g.type === 'LightGroup' && [...g.lights].sort().join() === selection.lightIds.join())
  if (same) return same[0]
  const made = await bridge.v1('POST', '/groups', { name: `${GROUP_PREFIX}${ruleName}`.slice(0, MAX_NAME), type: 'LightGroup', lights: selection.lightIds })
  return String(made[0].success.id)
}

/** Removes hidden groups made here that no rule uses any more. */
async function tidyGroups(bridge: HueBridge): Promise<void> {
  const [groups, rules] = await Promise.all([bridge.v1('GET', '/groups'), bridge.v1('GET', '/rules')])
  const used = JSON.stringify(rules)
  for (const [id, g] of Object.entries<any>(groups)) {
    if (g.type === 'LightGroup' && g.name.startsWith(GROUP_PREFIX) && !used.includes(`/groups/${id}/`)) await bridge.v1('DELETE', `/groups/${id}`)
  }
}

export interface Prepared {
  after: State
  notes: string[]
  run: (bridge: HueBridge) => Promise<void>
}

export function findLevels(state: State, sensor?: string): Resource {
  const all = state.filter((r) => r.type === 'light_levels')
  if (!all.length) throw new Error('This bridge has no light sensor. Hue motion sensors include one.')
  const matches = sensor ? all.filter((l) => l.metadata!.name!.toLowerCase() === sensor.toLowerCase()) : all
  if (matches.length !== 1) throw new Error(`Say which sensor: ${all.map((l) => l.metadata!.name).join(', ')}`)
  return matches[0]
}

export function prepareSensorRule(input: SensorRuleInput, state: State): Prepared {
  const name = input.name.trim()
  if (!name || name.length > MAX_NAME) throw new Error(`Rule names must be 1–${MAX_NAME} characters`)
  const minutes = input.for_minutes ?? 10
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 720) throw new Error('for_minutes must be a whole number from 0 to 720')
  if (input.between && !(TIME.test(input.between.from) && TIME.test(input.between.to))) throw new Error('Times in "between" must look like 07:00')
  if (input.turn === 'off' && (input.brightness !== undefined || input.kelvin !== undefined)) throw new Error('brightness and kelvin only apply when turning lights on')
  if (input.brightness !== undefined && !(input.brightness >= 1 && input.brightness <= 100)) throw new Error('brightness must be 1–100')
  if (input.kelvin !== undefined && !(input.kelvin >= 2000 && input.kelvin <= 6500)) throw new Error('kelvin must be 2000–6500')

  const same = state.filter((r) => r.type === 'sensor_rule' && r.metadata?.name?.toLowerCase() === name.toLowerCase())
  if (same.length > 1) throw new Error(`There are several rules named "${name}". Delete the extra ones by id first.`)
  const existing = same[0]
  const levels = findLevels(state, input.sensor)
  const lights = select(input.lights, state)
  const watch = input.watch ? select(input.watch, state) : lights
  const on = input.turn === 'on'
  const body: Record<string, unknown> = { on }
  if (input.brightness !== undefined) body.bri = Math.max(1, Math.round(input.brightness * 2.54))
  if (input.kelvin !== undefined) body.ct = kelvinToMirek(input.kelvin)

  const rule: Resource = {
    id: existing?.id ?? '(new rule)',
    type: 'sensor_rule',
    metadata: { name },
    enabled: input.enabled ?? true,
    sensor: levels.metadata!.name,
    when: input.when,
    for_minutes: minutes,
    ...(input.between ? { between: input.between } : {}),
    turn: input.turn,
    ...(body.bri !== undefined ? { brightness: input.brightness } : {}),
    // Shown the way the bridge will report it back, after rounding.
    ...(body.ct !== undefined ? { kelvin: Math.round(1e6 / (body.ct as number)) } : {}),
    lights: lights.names,
    watch: watch.names,
    raw: existing?.raw
  }
  const notes = [
    `The sensor reports about every 5 minutes${input.between ? ` and this applies from ${input.between.from} to ${input.between.to}` : ''}. While the rule applies it wins over manual changes: ${on ? 'lights switched off in a dark room come back on' : 'lights switched on in a bright room go off again'}.`,
    'Sensor rules don\'t show in the Hue app.'
  ]
  let after = [...state.filter((r) => r.id !== rule.id), rule]
  if (!levels.enabled) {
    after = after.map((r) => (r.id === levels.id || r.id === levels.raw.lightLevelId ? { ...r, enabled: true } : r))
    notes.push('The sensor\'s light reading is off, so it will be turned on. Motion detection is left as it is.')
  }

  return {
    after,
    notes,
    run: async (bridge) => {
      const target = await groupFor(bridge, lights, name)
      const watched = watch === lights ? target : await groupFor(bridge, watch, `${name} watch`)
      const flag = `/sensors/${levels.raw.v1Id}/state/${input.when === 'dark' ? 'dark' : 'daylight'}`
      const definition = {
        name,
        status: input.enabled === false ? 'disabled' : 'enabled',
        conditions: [
          // Checked on every report rather than on a change, so a room that is already dark at the start still counts.
          { address: `/sensors/${levels.raw.v1Id}/state/lastupdated`, operator: 'dx' },
          { address: flag, operator: 'eq', value: 'true' },
          ...(minutes ? [{ address: flag, operator: 'stable', value: duration(minutes) }] : []),
          { address: `/groups/${watched}/state/any_on`, operator: 'eq', value: String(!on) },
          ...(input.between ? [{ address: '/config/localtime', operator: 'in', value: `T${input.between.from}:00/T${input.between.to}:00` }] : [])
        ],
        actions: [{ address: `/groups/${target}/action`, method: 'PUT', body }]
      }
      if (!levels.enabled) await bridge.clip('PUT', `resource/light_level/${levels.raw.lightLevelId}`, { enabled: true })
      if (existing) await bridge.v1('PUT', `/rules/${existing.raw.v1Id}`, definition)
      else await bridge.v1('POST', '/rules', definition)
      await tidyGroups(bridge)
    }
  }
}

export function prepareLightLevels(input: { sensor?: string; dark_below: number; bright_from: number }, state: State): Prepared {
  const { dark_below: dark, bright_from: bright } = input
  if (!Number.isInteger(dark) || !Number.isInteger(bright) || dark < 0 || bright <= dark || bright > 65534) {
    throw new Error('Levels must be whole numbers from 0 to 65534, with bright_from above dark_below')
  }
  const levels = findLevels(state, input.sensor)
  return {
    after: state.map((r) => (r.id === levels.id ? { ...r, dark_below: dark, bright_from: bright } : r)),
    notes: [`That is roughly ${lux(dark)} lux and ${lux(bright)} lux. Every rule using this sensor is affected.`],
    run: async (bridge) => {
      await bridge.v1('PUT', `/sensors/${levels.raw.v1Id}/config`, { tholddark: dark, tholdoffset: bright - dark })
    }
  }
}

export async function deleteSensorRule(bridge: HueBridge, rule: Resource): Promise<void> {
  await bridge.v1('DELETE', `/rules/${rule.raw.v1Id}`)
  await tidyGroups(bridge)
}

export async function setSensorRuleEnabled(bridge: HueBridge, rule: Resource, enabled: boolean): Promise<void> {
  await bridge.v1('PUT', `/rules/${rule.raw.v1Id}`, { status: enabled ? 'enabled' : 'disabled' })
}
