// A pretend Hue Bridge: enough of both APIs, with the real bridge's quirks, to test without any lights.

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import https from 'node:https'
import os from 'node:os'
import path from 'node:path'

export const KEY = 'test-key'
export const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const ACCESSORY = '67d9395b-4403-42cc-b5f0-740b699d67c6'

function certificate() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hue-cert-'))
  const [key, cert] = [path.join(dir, 'key'), path.join(dir, 'cert')]
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=fake'], { stdio: 'ignore' })
  const pair = { key: fs.readFileSync(key), cert: fs.readFileSync(cert) }
  fs.rmSync(dir, { recursive: true })
  return pair
}

const light = (n, name, on) => ({
  id: id(n), type: 'light', id_v1: `/lights/${n}`, metadata: { name }, owner: { rid: id(100 + n), rtype: 'device' },
  on: { on }, dimming: { brightness: 50 }, color_temperature: { mirek: 370, mirek_valid: true }
})
const scene = (n, name, mirek) => ({
  id: id(n), type: 'scene', metadata: { name }, group: { rid: id(20), rtype: 'zone' }, status: { active: 'inactive' },
  actions: [1, 2, 3].map((l) => ({ target: { rid: id(l), rtype: 'light' }, action: { on: { on: true }, dimming: { brightness: 75 }, color_temperature: { mirek } } }))
})

function resources() {
  return [
    light(1, 'Desk', true), light(2, 'Shelf', true), light(3, 'Strip', true),
    { id: id(20), type: 'zone', id_v1: '/groups/20', metadata: { name: 'Studio' }, children: [1, 2, 3].map((l) => ({ rid: id(l), rtype: 'light' })), services: [{ rid: id(21), rtype: 'grouped_light' }] },
    { id: id(21), type: 'grouped_light', owner: { rid: id(20), rtype: 'zone' }, on: { on: true } },
    scene(30, 'Day', 370), scene(31, 'Evening', 455),
    {
      id: id(40), type: 'smart_scene', metadata: { name: 'Daily' }, group: { rid: id(20), rtype: 'zone' }, state: 'active', transition_duration: 60000,
      week_timeslots: [{
        recurrence: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
        timeslots: [
          { start_time: { kind: 'time', time: { hour: 0, minute: 0, second: 0 } }, target: { rid: id(30), rtype: 'scene' } },
          { start_time: { kind: 'sunset', time: { hour: 0, minute: 0, second: 0 } }, target: { rid: id(31), rtype: 'scene' } }
        ]
      }]
    },
    { id: id(50), type: 'device', metadata: { name: 'Dial' } },
    { id: id(51), type: 'behavior_instance', script_id: ACCESSORY, metadata: { name: 'Dial' }, enabled: true, status: 'running', configuration: { device: { rid: id(50), rtype: 'device' }, buttons: {} } },
    { id: id(60), type: 'device', metadata: { name: 'Hall sensor' } },
    { id: id(61), type: 'light_level', id_v1: '/sensors/5', owner: { rid: id(60), rtype: 'device' }, enabled: false, light: { light_level: 9000, light_level_valid: true } }
  ]
}

export async function startFakeBridge() {
  const all = new Map(resources().map((r) => [r.id, r]))
  const v1 = {
    rules: {},
    groups: { 20: { name: 'Studio', type: 'Zone', lights: ['1', '2', '3'] } },
    sensors: { 5: { type: 'ZLLLightLevel', config: { tholddark: 16000, tholdoffset: 7000 } } }
  }
  const state = { all, v1, writes: [], requests: 0, button: false, failNext: null }
  let next = 1000

  const apply = (target, body) => {
    for (const [k, v] of Object.entries(body)) target[k] = v && typeof v === 'object' && !Array.isArray(v) && k !== 'configuration' ? { ...target[k], ...v } : v
  }

  const clip = (method, type, rid, body) => {
    if (method === 'POST') {
      const made = { id: id(next++), ...body }
      all.set(made.id, made)
      return [{ rid: made.id, rtype: type }]
    }
    const target = all.get(rid)
    if (!target) throw new Error('Not Found')
    if (method === 'GET') return [target]
    if (method === 'DELETE') all.delete(rid)
    else if (type === 'grouped_light') for (const l of [1, 2, 3]) apply(all.get(id(l)), body)
    else if (type === 'scene' && body.recall) for (const a of target.actions) apply(all.get(a.target.rid), a.action)
    else {
      if (type === 'smart_scene') {
        const slots = (body.week_timeslots ?? target.week_timeslots).flatMap((w) => w.timeslots)
        if (slots.some((s) => s.start_time.kind === 'sunset' && s.start_time.time)) throw new Error('/week_timeslots/0/timeslots/1/start_time does not match exactly one schema')
      }
      apply(target, body)
    }
    return [{ rid, rtype: type }]
  }

  const old = (method, [kind, item, sub], body) => {
    if (kind === undefined) return {}
    const set = v1[kind]
    if (method === 'GET') return item ? set[item] : set
    if (method === 'POST') {
      const key = String(next++)
      set[key] = { ...body }
      return [{ success: { id: key } }]
    }
    if (method === 'DELETE') delete set[item]
    else Object.assign(sub ? set[item][sub] : set[item], body)
    return [{ success: {} }]
  }

  const server = https.createServer(certificate(), (req, res) => {
    state.requests++
    let text = ''
    req.on('data', (c) => (text += c))
    req.on('end', () => {
      const body = text ? JSON.parse(text) : undefined
      const send = (status, value) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value))
      const parts = req.url.split('/').slice(1)
      try {
        if (req.url === '/api' && req.method === 'POST') return send(200, state.button ? [{ success: { username: KEY, clientkey: 'client' } }] : [{ error: { type: 101, description: 'link button not pressed' } }])
        if (req.url === '/api/0/config') return send(200, { bridgeid: 'FAKE' })
        if (parts[0] === 'api') {
          if (parts[1] !== KEY) return send(200, [{ error: { type: 1, description: 'unauthorized user' } }])
          if (req.method !== 'GET') state.writes.push([req.method, `/${parts.slice(2).join('/')}`, body])
          return send(200, old(req.method, parts.slice(2), body))
        }
        if (req.headers['hue-application-key'] !== KEY) return send(403, { errors: [{ description: 'unauthorized' }] })
        if (req.url === '/eventstream/clip/v2') return res.writeHead(200, { 'Content-Type': 'text/event-stream' }).write(': hi\n\n')
        if (req.url === '/clip/v2/resource') return send(200, { data: [...all.values()], errors: [] })
        const [, , , type, rid] = parts
        if (req.method !== 'GET') {
          if (state.failNext === type) {
            state.failNext = null
            throw new Error('bridge says no')
          }
          state.writes.push([req.method, `${type}/${rid ?? ''}`, body])
        }
        send(200, { data: clip(req.method, type, rid, body), errors: [] })
      } catch (err) {
        send(400, { errors: [{ description: err.message }] })
      }
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return Object.assign(state, {
    address: `127.0.0.1:${server.address().port}`,
    /** Stands in for a different device answering at the same address. */
    replaceCertificate: () => server.setSecureContext(certificate()),
    close: () => {
      server.close()
      server.closeAllConnections()
    }
  })
}
