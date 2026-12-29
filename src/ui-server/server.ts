// Serves the optional browser UI from this computer, to this computer only.

import { randomBytes, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { discoverBridges, HueBridge, pairWithBridge, type HueError } from '../core/bridge.ts'
import { saveBackup } from '../core/changes.ts'
import { loadConfig, saveConfig, type BridgeConfig } from '../core/config.ts'

const UI_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ui')
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }
const MAX_BODY = 1_000_000
const RESOURCE_TYPE = /^[a-z_]+$/
const RESOURCE_ID = /^[0-9a-f-]{36}$/
const BACKED_UP = new Set(['scene', 'smart_scene', 'behavior_instance', 'room', 'zone'])

function readBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let text = ''
    req.setEncoding('utf8')
    req.on('data', (chunk: string) => {
      text += chunk
      if (text.length > MAX_BODY) reject(new Error('Request too large'))
    })
    req.on('end', () => {
      try {
        resolve(text ? JSON.parse(text) : {})
      } catch {
        reject(new Error('Invalid JSON'))
      }
    })
    req.on('error', reject)
  })
}

export interface UiServer {
  /** Opens the UI and signs this browser in. Works while the server runs. */
  url: string
  close: () => void
}

export async function startUiServer(port = 0): Promise<UiServer> {
  const token = randomBytes(24).toString('base64url')
  const listeners = new Set<http.ServerResponse>()
  let bridge: HueBridge | null = null
  let stream: 'connected' | 'disconnected' | null = null

  const broadcast = (event: string, data: unknown): void => {
    for (const res of listeners) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  }

  const connect = (config: BridgeConfig): void => {
    bridge?.close()
    bridge = new HueBridge(config)
    bridge.on('events', (events) => broadcast('hue', events))
    bridge.on('status', (status) => {
      stream = status
      broadcast('stream', status)
    })
    bridge.startStream()
  }
  const saved = loadConfig()
  if (saved) connect(saved)

  // The bridge's stream usually dies silently while the computer sleeps. A clock jump means it just woke.
  let lastTick = Date.now()
  const wakeCheck = setInterval(() => {
    if (Date.now() - lastTick > 20_000) bridge?.restartStream()
    lastTick = Date.now()
  }, 5000)

  const required = (): HueBridge => {
    if (!bridge) throw new Error('No bridge paired')
    return bridge
  }

  const api: Record<string, (body: any) => Promise<unknown> | unknown> = {
    'GET /api/status': () => ({ paired: !!bridge, ip: bridge?.config.ip, bridgeId: bridge?.config.bridgeId, stream }),
    'GET /api/discover': () => discoverBridges(),
    'GET /api/resources': () => required().clip('GET', 'resource'),
    'POST /api/pair': async ({ ip }) => {
      const config = await pairWithBridge(String(ip ?? '').trim())
      saveConfig(config)
      connect(config)
      return { ip: config.ip, bridgeId: config.bridgeId }
    },
    'POST /api/send': async ({ method, type, id, body }) => {
      const target = required()
      if (!['PUT', 'POST', 'DELETE'].includes(method) || !RESOURCE_TYPE.test(type ?? '') || (method === 'POST' ? id !== null : !RESOURCE_ID.test(id ?? ''))) throw new Error('Invalid request')
      const recallOnly = body && Object.keys(body).every((k) => k === 'recall')
      if (method !== 'POST' && BACKED_UP.has(type) && !recallOnly) {
        const [current] = await target.clip('GET', `resource/${type}/${id}`)
        if (current) saveBackup(current)
      }
      return target.clip(method, `resource/${type}${id ? `/${id}` : ''}`, body)
    }
  }

  const server = http.createServer(async (req, res) => {
    const { port: actual } = server.address() as { port: number }
    const cookieName = `hue_mcp_${actual}`
    const matches = (value: string | undefined | null): boolean => {
      const given = Buffer.from(value ?? '')
      const wanted = Buffer.from(token)
      return given.length === wanted.length && timingSafeEqual(given, wanted)
    }
    const reply = (status: number, body: string | Buffer, type = 'text/plain; charset=utf-8', extra: http.OutgoingHttpHeaders = {}): void => {
      res.writeHead(status, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
        ...extra
      })
      res.end(body)
    }
    try {
      // Other websites can point a hostname at this computer or send it requests; neither gets past these checks.
      const host = `127.0.0.1:${actual}`
      if (req.headers.host !== host) return reply(403, 'Forbidden')
      if (req.headers.origin && req.headers.origin !== `http://${host}`) return reply(403, 'Forbidden')
      const url = new URL(req.url ?? '/', `http://${host}`)

      if (url.pathname === '/open' && matches(url.searchParams.get('token'))) {
        return reply(302, '', undefined, { Location: '/', 'Set-Cookie': `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/` })
      }
      const cookie = (req.headers.cookie ?? '').split('; ').find((c) => c.startsWith(`${cookieName}=`))
      if (!matches(cookie?.slice(cookieName.length + 1))) return reply(401, 'Open the address printed by "hue-mcp ui" to sign in.')

      if (req.method === 'GET' && url.pathname === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' })
        res.write(`event: stream\ndata: ${JSON.stringify(stream ?? 'disconnected')}\n\n`)
        listeners.add(res)
        req.on('close', () => listeners.delete(res))
        return
      }
      const handler = api[`${req.method} ${url.pathname}`]
      if (handler) {
        if (req.method === 'POST' && req.headers['content-type'] !== 'application/json') return reply(415, 'Expected JSON')
        try {
          const data = await handler(req.method === 'POST' ? await readBody(req) : undefined)
          return reply(200, JSON.stringify({ data }), 'application/json')
        } catch (err) {
          return reply(400, JSON.stringify({ error: (err as Error).message, linkButton: (err as HueError).linkButton }), 'application/json')
        }
      }
      if (req.method !== 'GET') return reply(405, 'Not allowed')
      const file = path.normalize(path.join(UI_DIR, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)))
      if (!file.startsWith(UI_DIR + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return reply(404, 'Not found')
      reply(200, fs.readFileSync(file), TYPES[path.extname(file)] ?? 'application/octet-stream')
    } catch (err) {
      if (!res.headersSent) reply(500, 'Something went wrong')
      console.error((err as Error).message)
    }
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  const { port: actual } = server.address() as { port: number }
  return {
    url: `http://127.0.0.1:${actual}/open?token=${token}`,
    close: () => {
      clearInterval(wakeCheck)
      bridge?.close()
      for (const res of listeners) res.end()
      server.close()
      server.closeAllConnections()
    }
  }
}
