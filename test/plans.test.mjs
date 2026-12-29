import assert from 'node:assert/strict'
import { test } from 'node:test'
import { id } from './fake-bridge.mjs'
import { apply, bridge, CLI, call, client, plan, update, useBridge } from './helpers.mjs'

useBridge()

test('read-only tools are marked as such', async () => {
  const { tools } = await client.listTools()
  assert.deepEqual(tools.filter((t) => !t.annotations.readOnlyHint).map((t) => t.name).sort(), ['apply_plan', 'create_backup', 'pair_bridge'])
})

test('the assistant is told how to open the UI from any folder', () => {
  assert.ok(client.getInstructions().includes(`node ${JSON.stringify(CLI)} ui`))
})

test('status reads the bridge', async () => {
  const { text } = await call('get_status')
  assert.match(text, /Desk +on 50%, white 2703K/)
  assert.match(text, /Hall sensor +light reading off; dark below 16000, bright from 23000/)
})

test('a plan changes nothing; applying it makes exactly that change, once', async () => {
  const planned = await plan([update('light/desk', { on: true, brightness: 80, kelvin: 2500 })])
  assert.match(planned.text, /dimming\.brightness: 50 → 80/)
  assert.match(planned.text, /370 \(2703K\) → 400 \(2500K\)/)
  assert.equal(bridge.writes.length, 0)

  const done = await apply(planned)
  assert.equal(done.failed, false, done.text)
  assert.match(done.text, /dimming\.brightness: 50 → 80/)
  assert.equal(bridge.all.get(id(1)).color_temperature.mirek, 400)
  assert.equal(bridge.writes.length, 1)

  assert.equal((await apply(planned)).failed, true)
  assert.equal(bridge.writes.length, 1)
})

test('a plan is refused when the bridge changed after it was shown', async () => {
  const planned = await plan([update('light/Desk', { brightness: 80 })])
  bridge.all.get(id(1)).dimming.brightness = 10
  const result = await apply(planned)
  assert.equal(result.failed, true)
  assert.match(result.text, /changed since this plan/)
  assert.equal(bridge.writes.length, 0)
})

test('switching a zone lists its lights and warns that the smart scene stops', async () => {
  const { text } = await plan([update('zone/Studio', { on: false })])
  for (const name of ['Desk', 'Shelf', 'Strip']) assert.match(text, new RegExp(`light "${name}"\\n    on\\.on: true → false`))
  assert.match(text, /also stops the smart scene "Daily"/)
})

test('a failure part way says what was already done', async () => {
  const planned = await plan([update('light/Desk', { brightness: 80 }), update('scene/Day', { metadata: { name: 'Noon' } })])
  bridge.failNext = 'scene'
  const result = await apply(planned)
  assert.equal(result.failed, true)
  assert.match(result.text, /Step 2 of 2 failed: bridge says no\. The 1 before it was applied/)
})
