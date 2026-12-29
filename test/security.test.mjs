import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import { id, KEY } from './fake-bridge.mjs'
import { bridge, call, CLI, connectClient, env, home, useBridge } from './helpers.mjs'

useBridge()

test('nothing is sent when another certificate answers', async () => {
  await call('get_status')
  bridge.replaceCertificate()
  const fresh = await connectClient()
  const seen = bridge.requests
  const result = await fresh.callTool({ name: 'get_status', arguments: {} })
  await fresh.close()
  assert.equal(result.isError, true)
  assert.match(result.content[0].text, /certificate changed/)
  assert.equal(bridge.requests, seen)
})

test('pairing waits for the button and saves a private file', async () => {
  const { HUE_BRIDGE_IP, HUE_APP_KEY, ...bare } = env
  const fresh = await connectClient(bare)
  assert.match((await fresh.callTool({ name: 'get_status', arguments: {} })).content[0].text, /No Hue Bridge is set up/)
  setTimeout(() => (bridge.button = true), 1000)
  const paired = await fresh.callTool({ name: 'pair_bridge', arguments: { ip: bridge.address } })
  await fresh.close()
  assert.match(paired.content[0].text, /Paired\. Lights: Desk, Shelf, Strip/)
  assert.match(paired.content[0].text, /Saved a backup of the current setup \(1 zone, 2 scenes, 1 smart scene/)
  assert.doesNotMatch(paired.content[0].text, new RegExp(KEY))
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(home, 'config.json')).mode & 0o777, 0o600)
})

test('the UI answers only the browser it signed in', async () => {
  const ui = spawn(process.execPath, [CLI, 'ui', '--no-open'], { env })
  try {
    const url = new URL(await new Promise((resolve) => ui.stdout.on('data', (d) => resolve(/http\S+/.exec(d)[0]))))
    const get = (p, headers = {}, method = 'GET', body) =>
      new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: url.port, path: p, method, headers }, (res) => {
          let text = ''
          res.on('data', (c) => (text += c)).on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }))
        })
        req.on('error', reject)
        req.end(body)
      })
    assert.equal((await get('/api/resources')).status, 401)
    assert.equal((await get('/open?token=wrong')).status, 401)
    const opened = await get(url.pathname + url.search)
    assert.equal(opened.status, 302)
    const Cookie = opened.headers['set-cookie'][0].split(';')[0]
    assert.match((await get('/', { Cookie })).text, /<div id="root">/)
    assert.equal(JSON.parse((await get('/api/resources', { Cookie })).text).data.length, bridge.all.size)
    assert.equal((await get('/api/resources', { Cookie, Host: `evil.example:${url.port}` })).status, 403)
    const send = JSON.stringify({ method: 'PUT', type: 'light', id: id(1), body: { on: { on: false } } })
    const json = { Cookie, 'Content-Type': 'application/json' }
    assert.equal((await get('/api/send', { ...json, Origin: 'https://evil.example' }, 'POST', send)).status, 403)
    assert.equal((await get('/api/send', { Cookie, 'Content-Type': 'text/plain' }, 'POST', send)).status, 415)
    assert.equal(bridge.writes.length, 0)
    assert.equal((await get('/api/send', json, 'POST', send)).status, 200)
    assert.equal(bridge.all.get(id(1)).on.on, false)
    assert.equal((await get('/..%2fcli.js', { Cookie })).status, 404)
  } finally {
    ui.kill()
  }
})

test('connection problems say what to do', async () => {
  const status = async (changes) => {
    const other = await connectClient({ ...env, ...changes })
    const result = await other.callTool({ name: 'get_status', arguments: {} })
    await other.close()
    return result.content[0].text
  }
  assert.match(await status({ HUE_BRIDGE_IP: '127.0.0.1:1' }), /isn't a Hue Bridge.*pair again/)
  assert.match(await status({ HUE_APP_KEY: 'old-key' }), /no longer accepts this key/)
})
