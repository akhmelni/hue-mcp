import assert from 'node:assert/strict'
import { test } from 'node:test'
import { id } from './fake-bridge.mjs'
import { apply, bridge, call, plan, planId, useBridge } from './helpers.mjs'

useBridge()

test('sensor rules: created, read back, replaced, deleted, and hidden groups tidied', async () => {
  const rule = { name: 'Bright off', when: 'bright', between: { from: '07:00', to: '16:00' }, lights: ['Desk', 'Shelf'], turn: 'off' }
  const first = await call('plan_sensor_rule', rule)
  assert.match(first.text, /light reading is off, so it will be turned on/)
  const done = await apply({ id: planId(first.text) })
  assert.equal(done.failed, false, done.text)
  assert.equal(bridge.all.get(id(61)).enabled, true)
  assert.match((await call('get_status')).text, /Bright off: bright for 10 min, 07:00–16:00: turn off Desk, Shelf, if they are on/)

  // The same rule again is no change; a different one replaces it and drops the unused hidden group.
  assert.match((await call('plan_sensor_rule', rule)).text, /Nothing would change/)
  const second = await call('plan_sensor_rule', { ...rule, lights: ['zone/Studio'], when: 'dark', turn: 'on', brightness: 75, kelvin: 2500, watch: ['Desk'] })
  await apply({ id: planId(second.text) })
  const [only] = Object.values(bridge.v1.rules)
  assert.equal(Object.keys(bridge.v1.rules).length, 1)
  assert.deepEqual(only.actions, [{ address: '/groups/20/action', method: 'PUT', body: { on: true, bri: 191, ct: 400 } }])
  assert.deepEqual(Object.values(bridge.v1.groups).map((g) => g.lights.join()), ['1,2,3', '1'])

  await apply(await plan([{ action: 'delete', target: 'sensor_rule/Bright off' }]))
  assert.deepEqual(Object.keys(bridge.v1.rules), [])
  assert.deepEqual(Object.keys(bridge.v1.groups), ['20'])
})
