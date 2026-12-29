import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { id } from './fake-bridge.mjs'
import { apply, bridge, call, CLI, env, planId, useBridge } from './helpers.mjs'

useBridge()

test('light levels', async () => {
  const { text } = await call('plan_light_levels', { dark_below: 8500, bright_from: 10500 })
  await apply({ id: planId(text) })
  assert.deepEqual(bridge.v1.sensors[5].config, { tholddark: 8500, tholdoffset: 2000 })
  assert.equal((await call('plan_light_levels', { dark_below: 9000, bright_from: 9000 })).failed, true)
})

test('the command line previews unless --apply is given', async () => {
  const run = (...args) => promisify(execFile)(process.execPath, [CLI, ...args], { env })
  assert.match((await run('set', 'light/Desk', '{"on":false}')).stdout, /Nothing has been changed/)
  assert.equal(bridge.writes.length, 0)
  assert.match((await run('set', 'light/Desk', '{"on":false}', '--apply')).stdout, /Done/)
  assert.equal(bridge.all.get(id(1)).on.on, false)
})
