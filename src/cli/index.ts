// The `hue-mcp` command. Started by an MCP client it is the server; in a terminal it's a command line for the bridge.

import { spawn } from 'node:child_process'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { discoverBridges, HueBridge, pairWhenPressed } from '../core/bridge.ts'
import { applyPlan, listBackups, makePlan, restoreOperations, saveFullBackup, type Operation } from '../core/changes.ts'
import { BACKUP_DIR, loadConfig, saveConfig } from '../core/config.ts'
import { indexById, labelOf, readState, resolveTarget } from '../core/state.ts'
import { describeHome, describeStatus } from '../core/status.ts'
import { runMcpServer } from '../mcp/server.ts'
import { startUiServer } from '../ui-server/server.ts'
import { addToClaude } from './claude.ts'

const HELP = `hue-mcp ${__VERSION__}: control a Philips Hue bridge. Unofficial.

Setting up
  setup [ip]                      Do it all: pair, back up, add to Claude Code, show your home
  pair [ip]                       Get a key from the bridge (press its link button when asked),
                                  then back up the current setup
  mcp                             Run the MCP server; your MCP client starts this
  ui [--port <n>] [--no-open]     Open the browser UI, until you press Ctrl+C

Reading
  home                            Your home in short: rooms, automations and switches
  status                          Lights, scenes, automations, switches and sensors
  find <type> [text]              List resources, e.g. find scene relax
  get <type>/<name|id>            Full JSON of one resource
  backup                          Save everything on the bridge to a file
  backups                         List backups

Changing: these only show the planned from → to. Add --apply to make the change.
  set <type>/<name|id> '<json>'   e.g. set "light/Desk lamp" '{"on":true,"brightness":40,"kelvin":2700}'
                                  or   set room/Kitchen '{"on":false}'
  create <type> '<json>'          Create a scene, smart_scene, behavior_instance, room or zone
  delete <type>/<name|id>         Add --force if something still uses it
  rule '<json>'                   Add or replace a light sensor rule, e.g.
                                  '{"name":"Dark on","when":"dark","lights":["room/Office"],"turn":"on","brightness":75}'
  levels <dark_below> <bright_from>   Set what the light sensor counts as dark and bright
  restore <backup file> [item]    Put a backup back, or one item from it, e.g. scene/Relax
`

function connect(): HueBridge {
  const config = loadConfig()
  if (!config) throw new Error('No bridge set up yet. Run: hue-mcp pair')
  return new HueBridge(config)
}

function parseJson(text: string | undefined): any {
  if (!text) throw new Error('Missing JSON. See: hue-mcp help')
  try {
    return JSON.parse(text)
  } catch (err) {
    throw new Error(`Invalid JSON: ${(err as Error).message}`)
  }
}

async function change(bridge: HueBridge, operations: Operation[], apply: boolean, notes: string[] = []): Promise<void> {
  const plan = await makePlan(bridge, operations, notes)
  console.log('Planned (from → to):')
  console.log(plan.lines.length ? plan.lines.join('\n') : '  no visible change')
  for (const note of plan.notes) console.log(`note: ${note}`)
  if (!apply) return console.log('\nNothing has been changed. Add --apply to make this change.')
  const { lines, backups } = await applyPlan(bridge, plan)
  console.log('\nDone (from → to):')
  console.log(lines.length ? lines.join('\n') : '  nothing visible changed (a fade may still be running)')
  for (const b of backups) console.log(`backup: ${b}`)
}

async function pair(ip?: string): Promise<void> {
  let address = ip
  if (!address) {
    const found = await discoverBridges()
    if (!found.length) throw new Error('No bridge found. Look up its address in the Hue app and run: hue-mcp pair <ip>')
    if (found.length > 1) throw new Error(`Several bridges found. Run "hue-mcp pair <ip>" with one of: ${found.map((b) => b.ip).join(', ')}`)
    address = found[0].ip
  }
  console.log(`Press the round link button on top of the bridge at ${address} (waiting 5 minutes)…`)
  saveConfig(await pairWhenPressed(address, 5 * 60_000))
  console.log('Paired.')
  const bridge = connect()
  try {
    await backUp(bridge)
  } finally {
    bridge.close()
  }
}

async function setup(ip?: string): Promise<void> {
  if (loadConfig()) {
    console.log('Already paired.')
    const bridge = connect()
    try {
      await backUp(bridge)
    } finally {
      bridge.close()
    }
  } else await pair(ip)
  const problems = addToClaude()
  console.log(problems.length ? problems.map((p) => `note: ${p}`).join('\n') : 'Added to Claude Code.')
  const bridge = connect()
  try {
    console.log(`\n${describeHome(await readState(bridge))}`)
  } finally {
    bridge.close()
  }
}

async function backUp(bridge: HueBridge): Promise<void> {
  const { file, summary } = await saveFullBackup(bridge)
  console.log(`Backed up ${summary}.\nSaved to ${path.join(BACKUP_DIR, file)}`)
}

async function ui(port: string | undefined, open: boolean): Promise<void> {
  const number = port === undefined ? 0 : Number(port)
  if (!Number.isInteger(number) || number < 0 || number > 65535) throw new Error('--port must be a number from 0 to 65535')
  const server = await startUiServer(number)
  console.log(`Hue UI: ${server.url}\nOnly this computer can open it. Press Ctrl+C to stop.`)
  if (open) {
    const [command, args] = process.platform === 'darwin' ? ['open', [server.url]] : process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', server.url]] : ['xdg-open', [server.url]]
    // If no browser can be opened, the printed address still works.
    spawn(command as string, args as string[], { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
  }
  const stop = (): void => {
    server.close()
    process.exit(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { apply: { type: 'boolean' }, force: { type: 'boolean' }, port: { type: 'string' }, 'no-open': { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } }
  })
  const [command, a, b] = positionals
  if (values.version) return console.log(__VERSION__)
  if (values.help || command === 'help') return console.log(HELP)
  // MCP clients start the command with pipes; a person in a terminal gets the help.
  if (command === 'mcp' || (!command && !process.stdin.isTTY)) return runMcpServer()
  if (!command) return console.log(HELP)
  if (command === 'pair') return pair(a)
  if (command === 'setup') return setup(a)
  if (command === 'ui') return ui(values.port, !values['no-open'])
  if (command === 'backups') return console.log(listBackups().map((x) => `${x.file}  ${x.type} "${x.name}"`).join('\n') || 'No backups yet.')

  const need = (value: string | undefined, usage: string): string => {
    if (!value) throw new Error(`Usage: hue-mcp ${usage}`)
    return value
  }
  const bridge = connect()
  const apply = !!values.apply
  try {
    switch (command) {
      case 'home':
        return console.log(describeHome(await readState(bridge)))
      case 'status':
        return console.log(describeStatus(await readState(bridge)))
      case 'find': {
        const type = need(a, 'find <type> [text]')
        const state = await readState(bridge)
        const byId = indexById(state)
        for (const r of state.filter((x) => x.type === type)) {
          const label = labelOf(r, byId)
          if (!b || label.toLowerCase().includes(b.toLowerCase())) console.log(`${type}/${r.id}  ${label}`)
        }
        return
      }
      case 'get':
        return console.log(JSON.stringify(resolveTarget(need(a, 'get <type>/<name|id>'), await readState(bridge)), null, 2))
      case 'set':
        return await change(bridge, [{ action: 'update', target: need(a, 'set <type>/<name|id> \'<json>\''), body: parseJson(b) }], apply)
      case 'create':
        return await change(bridge, [{ action: 'create', type: need(a, 'create <type> \'<json>\''), body: parseJson(b) }], apply)
      case 'delete':
        return await change(bridge, [{ action: 'delete', target: need(a, 'delete <type>/<name|id>'), force: values.force }], apply)
      case 'rule':
        return await change(bridge, [{ action: 'sensor_rule', rule: parseJson(a) }], apply)
      case 'levels':
        return await change(bridge, [{ action: 'light_levels', levels: { dark_below: Number(a), bright_from: Number(b) } }], apply)
      case 'backup':
        return await backUp(bridge)
      case 'restore': {
        const { operations, notes } = await restoreOperations(bridge, need(a, 'restore <backup file> [item]'), b)
        if (!operations.length) return console.log(['Everything already matches this backup.', ...notes.map((n) => `note: ${n}`)].join('\n'))
        return await change(bridge, operations, apply, notes)
      }
      default:
        throw new Error(`Unknown command "${command}". See: hue-mcp help`)
    }
  } finally {
    bridge.close()
  }
}

main().catch((err) => {
  console.error(`error: ${(err as Error).message}`)
  process.exit(1)
})
