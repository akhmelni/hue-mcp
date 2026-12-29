import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { bridge, CLI, env, home, useBridge } from './helpers.mjs'

useBridge()

/** Runs setup without blocking, since the pretend bridge lives in this process. */
function setup(extra = {}) {
  return new Promise((resolve) => {
    let output = ''
    const run = spawn(process.execPath, [CLI, 'setup', bridge.address], { env: { ...env, CLAUDE_CONFIG_DIR: path.join(home, 'claude'), ...extra } })
    run.stdout.on('data', (d) => (output += d))
    run.stderr.on('data', (d) => (output += d))
    run.on('close', (code) => resolve({ code, output }))
  })
}

test('setup pairs, backs up, adds the skills and shows the home', async () => {
  bridge.button = true
  // No claude command on this PATH, so setup has to say what to run instead.
  const { code, output } = await setup({ HUE_BRIDGE_IP: '', HUE_APP_KEY: '', PATH: path.dirname(process.execPath) + path.delimiter + home })
  assert.equal(code, 0, output)
  assert.match(output, /Paired\.\nBacked up/)
  assert.match(output, /🏠 Your home/)
  assert.match(output, /\| Room \| Lights right now \|/)
  assert.ok(fs.existsSync(path.join(home, 'claude/skills/hue-lights/SKILL.md')))
  assert.ok(!output.includes(env.HUE_APP_KEY), 'the key is never printed')
  assert.equal(bridge.writes.length, 0)
})

test('setup leaves a skill of yours alone', async () => {
  const mine = path.join(home, 'claude/skills/hue-lights/SKILL.md')
  fs.mkdirSync(path.dirname(mine), { recursive: true })
  fs.writeFileSync(mine, 'my own skill')
  const { output } = await setup({ PATH: path.dirname(process.execPath) + path.delimiter + home })
  assert.match(output, /Already paired/)
  assert.match(output, /different skill called "hue-lights"/)
  assert.equal(fs.readFileSync(mine, 'utf8'), 'my own skill')
})

if (process.platform !== 'win32') {
  test('setup adds the server to Claude Code', async () => {
    const bin = path.join(home, 'bin')
    fs.mkdirSync(bin)
    fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\necho "$@" >> "${home}/calls"\n`, { mode: 0o755 })
    const { output } = await setup({ PATH: `${bin}:${env.PATH}` })
    assert.match(output, /Added to Claude Code\./)
    assert.equal(fs.readFileSync(path.join(home, 'calls'), 'utf8').trim(), `mcp add --scope user hue -- node ${CLI} mcp`)
  })
}
