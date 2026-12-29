// Starts a pretend bridge and an MCP client for each test.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { KEY, startFakeBridge } from './fake-bridge.mjs'

export const CLI = path.resolve('dist/cli.js')
export let bridge, client, home, env

export async function connectClient(environment = env) {
  const made = new Client({ name: 'test', version: '1' })
  await made.connect(new StdioClientTransport({ command: process.execPath, args: [CLI], env: environment }))
  return made
}

export function useBridge() {
  beforeEach(async () => {
    bridge = await startFakeBridge()
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'hue-mcp-'))
    env = { PATH: process.env.PATH, HOME: home, HUE_MCP_HOME: home, HUE_BRIDGE_IP: bridge.address, HUE_APP_KEY: KEY }
    client = await connectClient()
  })
  afterEach(async () => {
    await client.close()
    bridge.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
}

export async function call(name, args = {}) {
  const result = await client.callTool({ name, arguments: args })
  return { text: result.content[0].text, failed: !!result.isError }
}
export const planId = (text) => /Plan (\S+)\./.exec(text)[1]
export async function plan(operations) {
  const { text, failed } = await call('plan_change', { operations })
  assert.equal(failed, false, text)
  return { text, id: planId(text) }
}
export const apply = (planned) => call('apply_plan', { plan_id: planned.id })
export const update = (target, body) => ({ action: 'update', target, body })
