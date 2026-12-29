// Connects the UI to the local server started by `hue-mcp ui`.

import type { HueApi } from './types'

async function call(path: string, body?: unknown): Promise<any> {
  const res = await fetch(`/api/${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {
    throw new Error('hue-mcp has stopped. Run "hue-mcp ui" again.')
  })
  const reply = await res.json().catch(() => ({ error: 'Open the address printed by "hue-mcp ui" to sign in.' }))
  if (!res.ok) throw Object.assign(new Error(reply.error), { linkButton: reply.linkButton })
  return reply.data
}

let source: EventSource | undefined

function subscribe(event: string, callback: (payload: any) => void): () => void {
  source ??= new EventSource('/api/events')
  const events = source
  const listener = (e: MessageEvent): void => callback(JSON.parse(e.data))
  events.addEventListener(event, listener)
  return () => events.removeEventListener(event, listener)
}

const api: HueApi = {
  status: () => call('status'),
  discover: () => call('discover'),
  pair: (ip) => call('pair', { ip }),
  getAll: () => call('resources'),
  send: (method, type, id, body) => call('send', { method, type, id, body }),
  onEvents: (callback) => subscribe('hue', callback),
  onStream: (callback) => {
    const stop = subscribe('stream', callback)
    // The local server going away looks the same to the UI as the bridge going away.
    const lost = (): void => callback('disconnected')
    const events = source!
    events.addEventListener('error', lost)
    return () => {
      stop()
      events.removeEventListener('error', lost)
    }
  }
}

window.hue = api
