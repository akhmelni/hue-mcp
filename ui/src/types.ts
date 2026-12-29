export interface Ref {
  rid: string
  rtype: string
}

/** Any CLIP v2 resource. Fields vary by `type`, so the rest stays loosely typed. */
export interface Resource {
  id: string
  type: string
  metadata?: { name: string; archetype?: string; control_id?: number }
  owner?: Ref
  [key: string]: any
}

export interface HueEvent {
  type: 'add' | 'update' | 'delete' | 'error'
  data: Resource[]
}

export interface HueApi {
  status(): Promise<{ paired: boolean; ip?: string; bridgeId?: string; stream: 'connected' | 'disconnected' | null }>
  discover(): Promise<{ id: string; ip: string }[]>
  pair(ip: string): Promise<{ ip: string; bridgeId?: string }>
  getAll(): Promise<Resource[]>
  send(method: 'PUT' | 'POST' | 'DELETE', type: string, id: string | null, body?: unknown): Promise<Ref[]>
  onEvents(callback: (events: HueEvent[]) => void): () => void
  onStream(callback: (status: 'connected' | 'disconnected') => void): () => void
}

declare global {
  interface Window {
    hue: HueApi
  }
}
