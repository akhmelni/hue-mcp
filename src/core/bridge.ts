// Talks to a Hue Bridge on the local network: requests, the live event stream, discovery and pairing.

import { EventEmitter } from 'node:events'
import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'
import { getPin, setPin, type BridgeConfig } from './config.ts'

export class HueError extends Error {
  /** True when the bridge is waiting for someone to press its link button. */
  linkButton?: boolean
}

function parseAddress(address: string): { host: string; port: number } {
  const [host, port] = address.split(':')
  if (!net.isIPv4(host) || (port !== undefined && !/^\d{1,5}$/.test(port))) throw new HueError('Enter the bridge\'s IP address, like 192.168.1.20')
  return { host, port: port ? Number(port) : 443 }
}

/** Says what a connection problem means and what to do, instead of an error code. */
function explain(err: Error, address: string): Error {
  switch ((err as NodeJS.ErrnoException).code) {
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
    case 'EHOSTDOWN': {
      const mac = process.platform === 'darwin' ? ' On a Mac, also check that this app is allowed under System Settings → Privacy & Security → Local Network.' : ''
      return new HueError(`Can't reach the bridge at ${address}. Check that this computer is on the same network, and that the bridge is on and still at that address.${mac}`)
    }
    case 'ECONNREFUSED':
      return new HueError(`Something at ${address} answered, but it isn't a Hue Bridge. The bridge may have a new address: pair again to find it.`)
    case 'ECONNRESET':
    case 'EPIPE':
      return new HueError('The bridge closed the connection. Try again in a moment.')
    default:
      return err
  }
}

interface Pin {
  get(): string | undefined
  learn(fingerprint: string): void
}

const savedPin = (address: string): Pin => ({ get: () => getPin(address), learn: (fp) => setPin(address, fp) })

/**
 * The bridge's certificate isn't vouched for by a public authority, so instead of turning
 * verification off we remember its fingerprint the first time and refuse anything else later.
 * The check runs before the socket is handed to http, so the key is never sent to an impostor.
 */
function pinnedAgent(address: string, pin: Pin, keepAlive: boolean): https.Agent {
  const { host, port } = parseAddress(address)
  const agent = new https.Agent({ keepAlive, maxSockets: 4 })
  const createConnection = (_options: unknown, callback: (err: Error | null, socket?: net.Socket) => void): undefined => {
    let done = false
    const finish = (err: Error | null, socket?: net.Socket): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (err) socket?.destroy()
      callback(err && explain(err, address), err ? undefined : socket)
    }
    const socket = tls.connect({ host, port, rejectUnauthorized: false })
    const timer = setTimeout(() => finish(Object.assign(new Error(), { code: 'EHOSTUNREACH' }), socket), 8000)
    socket.once('secureConnect', () => {
      const fingerprint = socket.getPeerCertificate().fingerprint256
      const pinned = pin.get()
      if (!pinned) pin.learn(fingerprint)
      else if (pinned !== fingerprint) {
        return finish(new HueError('The bridge\'s certificate changed, so the key was not sent. If you replaced or reset the bridge, pair again.'), socket)
      }
      finish(null, socket)
    })
    socket.on('error', (err) => finish(err, socket))
    return undefined
  }
  Object.assign(agent, { createConnection })
  return agent
}

interface RawResponse {
  status: number
  body: any
}

function rawRequest(agent: https.Agent, address: string, method: string, path: string, body?: unknown, appKey?: string): Promise<RawResponse> {
  const { host, port } = parseAddress(address)
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body)
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (appKey) headers['hue-application-key'] = appKey
    if (payload) {
      headers['Content-Type'] = 'application/json'
      headers['Content-Length'] = String(Buffer.byteLength(payload))
    }
    const req = https.request({ host, port, method, path, agent, headers, timeout: 10000 }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let parsed: unknown = text
        try {
          parsed = text ? JSON.parse(text) : null
        } catch {
          // not JSON; keep the text
        }
        resolve({ status: res.statusCode ?? 0, body: parsed })
      })
      res.on('error', reject)
    })
    req.on('timeout', () => req.destroy(new HueError(`Bridge at ${address} did not respond`)))
    req.on('error', (err) => reject(explain(err, address)))
    if (payload) req.write(payload)
    req.end()
  })
}

const REFUSED = 'The bridge no longer accepts this key. It may have been reset or the key removed: pair again.'

export class HueBridge extends EventEmitter {
  readonly config: BridgeConfig
  private readonly agent: https.Agent
  private readonly streamAgent: https.Agent
  private streamReq?: ReturnType<typeof https.request>
  private retryTimer?: NodeJS.Timeout
  private closed = false
  private streamGeneration = 0
  private connectStream?: () => void

  constructor(config: BridgeConfig) {
    super()
    this.config = config
    const pin = savedPin(config.ip)
    this.agent = pinnedAgent(config.ip, pin, true)
    this.streamAgent = pinnedAgent(config.ip, pin, false)
  }

  /** Calls the current (CLIP v2) API and returns `data`, throwing with the bridge's own error text. */
  async clip(method: string, path: string, body?: unknown): Promise<any[]> {
    const res = await rawRequest(this.agent, this.config.ip, method, `/clip/v2/${path}`, body, this.config.appKey)
    if (res.status >= 400 || res.body?.errors?.length) {
      if (res.status === 401 || res.status === 403) throw new HueError(REFUSED)
      const detail = res.body?.errors?.map((e: { description: string }) => e.description).join('; ')
      throw new HueError(detail || `Bridge returned HTTP ${res.status}`)
    }
    return res.body?.data ?? []
  }

  /** Calls the older v1 API, the only one that offers rules based on a sensor's light level. */
  async v1(method: string, path: string, body?: unknown): Promise<any> {
    const res = await rawRequest(this.agent, this.config.ip, method, `/api/${encodeURIComponent(this.config.appKey)}${path}`, body)
    if (res.status >= 400) throw new HueError(`Bridge returned HTTP ${res.status}`)
    const failed = Array.isArray(res.body) ? res.body.find((r) => r?.error) : undefined
    if (failed) throw new HueError(failed.error.type === 1 ? REFUSED : failed.error.description)
    return res.body
  }

  /**
   * Keeps the bridge's event stream open, reconnecting with backoff. Emits `events` with each batch
   * and `status` ('connected' | 'disconnected'). Refetch on every 'connected': events may have been missed.
   */
  startStream(): void {
    const { host, port } = parseAddress(this.config.ip)
    let backoff = 1000
    const connect = (): void => {
      if (this.closed) return
      const generation = ++this.streamGeneration
      let retried = false
      const retry = (): void => {
        // A stream replaced by restartStream() must not schedule a second connection.
        if (retried || this.closed || generation !== this.streamGeneration) return
        retried = true
        this.emit('status', 'disconnected')
        this.retryTimer = setTimeout(connect, backoff)
        backoff = Math.min(backoff * 2, 30000)
      }
      const req = https.request(
        { host, port, path: '/eventstream/clip/v2', agent: this.streamAgent, headers: { 'hue-application-key': this.config.appKey, Accept: 'text/event-stream' } },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume()
            return retry()
          }
          backoff = 1000
          this.emit('status', 'connected')
          res.setEncoding('utf8')
          let buffer = ''
          res.on('data', (chunk: string) => {
            buffer += chunk.replace(/\r\n/g, '\n')
            let end: number
            while ((end = buffer.indexOf('\n\n')) >= 0) {
              const block = buffer.slice(0, end)
              buffer = buffer.slice(end + 2)
              const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n')
              if (!data) continue
              try {
                this.emit('events', JSON.parse(data))
              } catch {
                // ignore malformed event blocks
              }
            }
          })
          res.on('end', retry)
          res.on('error', retry)
        }
      )
      req.on('error', retry)
      // After the computer sleeps, the connection can die without an error or an end.
      req.on('socket', (socket) => socket.setKeepAlive(true, 30000))
      req.end()
      this.streamReq = req
    }
    this.connectStream = () => {
      clearTimeout(this.retryTimer)
      backoff = 1000
      this.streamReq?.destroy()
      connect()
    }
    connect()
  }

  /** Drops the event stream and opens a fresh one. */
  restartStream(): void {
    this.connectStream?.()
  }

  close(): void {
    this.closed = true
    clearTimeout(this.retryTimer)
    this.streamReq?.destroy()
    this.agent.destroy()
    this.streamAgent.destroy()
  }
}

export interface DiscoveredBridge {
  id: string
  ip: string
}

/** Asks Hue's discovery service which bridges share this network's public address. */
export async function discoverBridges(): Promise<DiscoveredBridge[]> {
  const res = await fetch('https://discovery.meethue.com/', { signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new HueError(`Discovery failed (HTTP ${res.status}). Enter the bridge's IP address instead.`)
  const list = (await res.json()) as { id: string; internalipaddress: string }[]
  return list.map((b) => ({ id: b.id, ip: b.internalipaddress }))
}

/** Asks the bridge for a key once. Works only within about 30 seconds of the link button being pressed. */
export async function pairWithBridge(ip: string): Promise<BridgeConfig> {
  // Pairing is a deliberate fresh start, so the bridge's certificate is learned anew.
  let fingerprint: string | undefined
  const agent = pinnedAgent(ip, { get: () => fingerprint, learn: (fp) => (fingerprint = fp) }, false)
  try {
    const res = await rawRequest(agent, ip, 'POST', '/api', { devicetype: 'hue_mcp#local', generateclientkey: true })
    const result = res.body?.[0]
    if (result?.error) {
      const waiting = result.error.type === 101
      throw Object.assign(new HueError(waiting ? 'Press the link button on the bridge, then try again' : result.error.description), { linkButton: waiting })
    }
    if (!result?.success) throw new HueError('Unexpected response. Is that the address of a Hue Bridge?')
    const info = await rawRequest(agent, ip, 'GET', '/api/0/config')
    if (fingerprint) setPin(ip, fingerprint)
    return { ip, appKey: result.success.username, clientKey: result.success.clientkey, bridgeId: info.body?.bridgeid }
  } finally {
    agent.destroy()
  }
}

/** Keeps trying to pair until the button is pressed or time runs out. */
export async function pairWhenPressed(ip: string, waitMs: number): Promise<BridgeConfig> {
  const deadline = Date.now() + waitMs
  for (;;) {
    try {
      return await pairWithBridge(ip)
    } catch (err) {
      if (!(err as HueError).linkButton) throw err
      if (Date.now() + 1500 > deadline) throw new HueError('The link button wasn\'t pressed in time. Press the round button on top of the bridge and try again.')
    }
    await new Promise((r) => setTimeout(r, 1500))
  }
}
