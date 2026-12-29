import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export interface BridgeConfig {
  /** Address of the bridge, optionally with a port ("192.168.1.20" or "192.168.1.20:443"). */
  ip: string
  appKey: string
  clientKey?: string
  bridgeId?: string
}

/** Everything this tool saves lives here: the bridge key, certificate pins and backups. */
export const HOME_DIR = process.env.HUE_MCP_HOME || path.join(os.homedir(), '.hue-mcp')
const CONFIG_FILE = path.join(HOME_DIR, 'config.json')
const PINS_FILE = path.join(HOME_DIR, 'pins.json')
export const BACKUP_DIR = path.join(HOME_DIR, 'backups')

function readJson<T>(file: string): T | null {
  let text: string
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return null
  }
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error(`${file} is not valid JSON. Fix or delete it.`)
  }
}

export function writePrivate(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  fs.writeFileSync(file, JSON.stringify(value, null, 2), { mode: 0o600 })
}

/** HUE_BRIDGE_IP and HUE_APP_KEY win over the saved file, so a client can be configured by environment alone. */
export function loadConfig(): BridgeConfig | null {
  const { HUE_BRIDGE_IP: ip, HUE_APP_KEY: appKey } = process.env
  if (ip && appKey) return { ip, appKey }
  return readJson<BridgeConfig>(CONFIG_FILE)
}

export const saveConfig = (config: BridgeConfig): void => writePrivate(CONFIG_FILE, config)

export const getPin = (address: string): string | undefined => readJson<Record<string, string>>(PINS_FILE)?.[address]

export function setPin(address: string, fingerprint: string): void {
  writePrivate(PINS_FILE, { ...readJson<Record<string, string>>(PINS_FILE), [address]: fingerprint })
}
