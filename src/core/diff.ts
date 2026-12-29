// Describes the difference between two snapshots, field by field, as "from → to".

import { indexById, labelOf, type State } from './state.ts'

/** Fields that change by themselves or only repeat another field. */
const NOISE = /(^|\.)(updated|last_event|button_report|rotary_report|last_actions_update|last_recall|last_triggered|reading|raw|id_v1|dependees|repeat_interval|mirek_valid)(\.|\[|$)/
/** Resources that change by themselves. Group totals are left out too: their lights are listed instead. */
const QUIET = new Set(['zigbee_connectivity', 'device_power', 'temperature', 'geolocation', 'device_software_update', 'zigbee_device_discovery', 'bridge', 'grouped_light', 'grouped_motion', 'grouped_light_level'])

function flatten(value: any, prefix = '', out: Record<string, unknown> = {}): Record<string, unknown> {
  if (Array.isArray(value) ? value.some((v) => v && typeof v === 'object') : value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) flatten(v, Array.isArray(value) ? `${prefix}[${k}]` : prefix ? `${prefix}.${k}` : k, out)
  } else out[prefix] = value
  return out
}

function show(key: string, v: unknown): string {
  if (v === undefined || v === null) return '(none)'
  if (typeof v !== 'number') return JSON.stringify(v)
  const n = String(Math.round(v * 100) / 100)
  return key.endsWith('mirek') && v ? `${n} (${Math.round(1e6 / v)}K)` : n
}

export function diff(before: State, after: State): string[] {
  const from = indexById(before)
  const to = indexById(after)
  const names = indexById([...before, ...after])
  const lines: string[] = []
  for (const r of after) {
    if (QUIET.has(r.type)) continue
    const old = from.get(r.id)
    const b = old ? flatten(old) : {}
    const a = flatten(r)
    const changed = [...new Set([...Object.keys(b), ...Object.keys(a)])]
      .filter((k) => !NOISE.test(k) && !(r.type === 'light_level' && /^light\./.test(k)) && show(k, b[k]) !== show(k, a[k]))
      .sort()
    if (!old) {
      lines.push(`+ create ${labelOf(r, names)}`)
      for (const k of changed) if (!['id', 'type', 'metadata.name'].includes(k)) lines.push(`    ${k}: ${show(k, a[k])}`)
    } else if (changed.length) {
      lines.push(`~ ${labelOf(r, names)}`)
      for (const k of changed) lines.push(`    ${k}: ${show(k, b[k])} → ${show(k, a[k])}`)
    }
  }
  for (const r of before) if (!to.has(r.id) && !QUIET.has(r.type)) lines.push(`- delete ${labelOf(r, names)}`)
  return lines
}
