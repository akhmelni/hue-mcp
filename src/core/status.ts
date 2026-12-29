// The bridge at a glance, in plain text.

import { lux } from './rules.ts'
import { ACCESSORY_SCRIPT, indexById, lightsInGroup, nameOf, type Resource, type State } from './state.ts'

function describeLight(l: Resource): string {
  if (!l.on?.on) return 'off'
  const parts = [`on ${Math.round(l.dimming?.brightness ?? 100)}%`]
  if (l.color_temperature?.mirek_valid && l.color_temperature.mirek) parts.push(`white ${Math.round(1e6 / l.color_temperature.mirek)}K`)
  else if (l.color?.xy) parts.push(`color xy(${l.color.xy.x.toFixed(3)}, ${l.color.xy.y.toFixed(3)})`)
  if (l.effects?.status && l.effects.status !== 'no_effect') parts.push(`effect ${l.effects.status}`)
  return parts.join(', ')
}

function describePress(p: any, name: (id?: string) => string): string {
  if (!p) return 'nothing'
  if (p.action) return String(p.action)
  const scene = (entry: any): string => name(entry?.action?.recall?.rid)
  if (p.recall_single_extended) return `${p.recall_single_extended.actions.map(scene).join(', ')}${p.recall_single_extended.with_off?.enabled ? ' (press again = off)' : ''}`
  if (p.scene_cycle_extended) return `cycle ${p.scene_cycle_extended.slots.map((s: any) => scene(s[0])).join(' > ')}`
  if (p.time_based_extended) return `by time: ${p.time_based_extended.slots.map((s: any) => `${s.start_time.hour}:${String(s.start_time.minute).padStart(2, '0')} ${scene(s.actions[0])}`).join(', ')}`
  return JSON.stringify(p)
}

export function describeRule(r: Resource): string {
  if (r.custom) return 'custom rule'
  const look = [r.brightness && `${r.brightness}%`, r.kelvin && `${r.kelvin}K`].filter(Boolean).join(', ')
  const watched = r.watch.join() === r.lights.join() ? 'they are' : `${r.watch.join(', ')} ${r.watch.length === 1 ? 'is' : 'are'}`
  return `${r.when} for ${r.for_minutes} min${r.between ? `, ${r.between.from}–${r.between.to}` : ''}: turn ${r.turn} ${r.lights.join(', ')}${look ? ` (${look})` : ''}, if ${watched} ${r.turn === 'on' ? 'all off' : 'on'}`
}

export function describeStatus(state: State): string {
  const byId = indexById(state)
  const name = (id?: string): string => nameOf(id ? byId.get(id) : undefined, byId)
  const of = (type: string): Resource[] => state.filter((r) => r.type === type)
  const out: string[] = []
  for (const g of [...of('room'), ...of('zone'), ...of('bridge_home')]) {
    const active = [
      ...of('scene').filter((s) => s.group?.rid === g.id && s.status?.active && s.status.active !== 'inactive'),
      ...of('smart_scene').filter((s) => s.group?.rid === g.id && s.state === 'active')
    ]
    if (g.type === 'bridge_home' && !active.length) continue
    out.push(`${g.type === 'bridge_home' ? 'whole home' : g.type} ${g.type === 'bridge_home' ? '' : nameOf(g, byId)}`.trimEnd())
    if (g.type !== 'bridge_home') for (const id of lightsInGroup(g, byId)) out.push(`  ${name(id).padEnd(18)} ${describeLight(byId.get(id)!)}`)
    if (active.length) out.push(`  active: ${active.map((s) => nameOf(s, byId)).join(', ')}`)
  }

  const scripts = new Map(of('behavior_script').map((s) => [s.id, s.metadata?.name]))
  out.push('', 'automations')
  for (const b of of('behavior_instance')) {
    out.push(`  ${nameOf(b, byId).padEnd(22)} ${scripts.get(b.script_id) ?? b.script_id}, ${b.enabled ? 'enabled' : 'paused'}, ${b.status}`)
    if (b.script_id !== ACCESSORY_SCRIPT) continue
    const buttons = Object.entries<any>(b.configuration?.buttons ?? {})
      .map(([id, config]) => ({ number: byId.get(id)?.metadata?.control_id ?? 0, config }))
      .sort((x, y) => x.number - y.number)
    const where = (list: any[] = []): string => list.map((w) => name(w.group?.rid)).join(', ')
    for (const { number, config } of buttons) {
      out.push(`    button ${number}: ${describePress(config.on_short_release, name)}; hold: ${describePress(config.on_long_press, name)}  [${where(config.where)}]`)
    }
    for (const r of Object.values<any>(b.configuration?.rotaries ?? {})) out.push(`    dial: dims ${where(r.where)}`)
  }

  const levels = of('light_levels')
  if (levels.length) {
    out.push('', 'light sensors')
    for (const l of levels) {
      const reading = !l.enabled ? 'light reading off' : l.reading === null ? 'no reading yet' : `reads ${l.reading} (about ${lux(l.reading)} lux)`
      out.push(`  ${l.metadata!.name!.padEnd(22)} ${reading}; dark below ${l.dark_below}, bright from ${l.bright_from}`)
    }
  }
  const rules = of('sensor_rule')
  if (rules.length) {
    out.push('', 'sensor rules (not shown in the Hue app)')
    for (const r of rules) out.push(`  ${r.metadata!.name}${r.enabled ? '' : ' (paused)'}: ${describeRule(r)}`)
  }
  return out.join('\n')
}
