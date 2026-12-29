import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ACCESSORY, id } from './fake-bridge.mjs'
import { apply, bridge, call, plan, planId, update, useBridge } from './helpers.mjs'

useBridge()

test('editing a smart scene leaves out the sunset placeholder the bridge rejects', async () => {
  const planned = await plan([update('smart_scene/Daily', { transition_duration: 300000 })])
  assert.doesNotMatch(planned.text, /week_timeslots/)
  const result = await apply(planned)
  assert.equal(result.failed, false, result.text)
  assert.equal(bridge.all.get(id(40)).transition_duration, 300000)
})

test('later operations can use what earlier ones created', async () => {
  const actions = [1, 2, 3].map((l) => ({ target: { rid: id(l), rtype: 'light' }, action: { on: true, kelvin: 2200 } }))
  const planned = await plan([
    { action: 'create', type: 'scene', body: { metadata: { name: 'Cozy' }, group: { rid: id(20), rtype: 'zone' }, actions } },
    update('scene/$created:1', { recall: { action: 'active' } })
  ])
  assert.match(planned.text, /create scene "Cozy"/)
  const result = await apply(planned)
  assert.equal(result.failed, false, result.text)
  assert.equal(bridge.all.get(id(1)).color_temperature.mirek, 455)
})

test('a switch can\'t be given a second configuration', async () => {
  const body = { script_id: ACCESSORY, configuration: { device: { rid: id(50), rtype: 'device' } } }
  const { text, failed } = await call('plan_change', { operations: [{ action: 'create', type: 'behavior_instance', body }] })
  assert.equal(failed, true)
  assert.match(text, /already has a configuration/)
})

test('deleting something in use is refused; deleting and restoring round-trips', async () => {
  const blocked = await call('plan_change', { operations: [{ action: 'delete', target: 'scene/Day' }] })
  assert.match(blocked.text, /used by smart_scene "Daily"/)

  await apply(await plan([{ action: 'delete', target: 'smart_scene/Daily' }]))
  assert.equal(bridge.all.has(id(40)), false)
  const file = (await call('list_backups')).text.split('  ')[0]
  const restored = await call('plan_restore', { file })
  const done = await apply({ id: planId(restored.text) })
  assert.equal(done.failed, false, done.text)
  assert.ok([...bridge.all.values()].some((r) => r.type === 'smart_scene' && r.metadata.name === 'Daily'))
})
