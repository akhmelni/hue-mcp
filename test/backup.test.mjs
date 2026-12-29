import assert from 'node:assert/strict'
import { test } from 'node:test'
import { id } from './fake-bridge.mjs'
import { apply, bridge, call, plan, planId, useBridge } from './helpers.mjs'

useBridge()

const backUp = async () => /Saved (\S+):/.exec((await call('create_backup')).text)[1]
const names = (type) => [...bridge.all.values()].filter((r) => r.type === type).map((r) => r.metadata.name).sort()

test('a full backup brings back deleted and edited things, still linked together', async () => {
  const file = await backUp()
  assert.equal(bridge.writes.length, 0)
  assert.match((await call('plan_restore', { file })).text, /Everything already matches/)

  await apply(await plan([
    { action: 'delete', target: 'smart_scene/Daily' },
    { action: 'delete', target: 'scene/Day' },
    { action: 'update', target: 'scene/Evening', body: { metadata: { name: 'Late' } } }
  ]))
  assert.deepEqual([names('scene'), names('smart_scene')], [['Late'], []])

  const planned = await call('plan_restore', { file })
  assert.match(planned.text, /create scene "Day"/)
  assert.match(planned.text, /metadata\.name: "Late" → "Evening"/)
  const done = await apply({ id: planId(planned.text) })
  assert.equal(done.failed, false, done.text)
  assert.deepEqual([names('scene'), names('smart_scene')], [['Day', 'Evening'], ['Daily']])

  // The smart scene points at the new copy of "Day", not the id that no longer exists.
  const all = [...bridge.all.values()]
  const day = all.find((r) => r.type === 'scene' && r.metadata.name === 'Day')
  assert.notEqual(day.id, id(30))
  assert.equal(all.find((r) => r.type === 'smart_scene').week_timeslots[0].timeslots[0].target.rid, day.id)
})

test('one item can be restored from a full backup, sending only what differs', async () => {
  const file = await backUp()
  bridge.all.get(id(51)).metadata = { name: 'Renamed dial' }
  bridge.all.get(id(31)).metadata = { name: 'Renamed scene' }
  const planned = await call('plan_restore', { file, item: 'behavior_instance/Dial' })
  assert.doesNotMatch(planned.text, /Renamed scene/)
  await apply({ id: planId(planned.text) })
  assert.deepEqual(bridge.writes, [['PUT', `behavior_instance/${id(51)}`, { metadata: { name: 'Dial' } }]])
})

test('sensor rules and light levels come back too, paused if they were', async () => {
  const rule = await call('plan_sensor_rule', { name: 'Bright off', when: 'bright', lights: ['Desk'], turn: 'off' })
  await apply({ id: planId(rule.text) })
  await apply(await plan([{ action: 'update', target: 'sensor_rule/Bright off', body: { enabled: false } }]))
  const file = await backUp()
  await apply(await plan([{ action: 'delete', target: 'sensor_rule/Bright off' }]))
  bridge.v1.sensors[5].config = { tholddark: 1000, tholdoffset: 1000 }
  const planned = await call('plan_restore', { file })
  const done = await apply({ id: planId(planned.text) })
  assert.equal(done.failed, false, done.text)
  assert.equal(Object.values(bridge.v1.rules)[0].status, 'disabled')
  assert.deepEqual(bridge.v1.sensors[5].config, { tholddark: 16000, tholdoffset: 7000 })
})
