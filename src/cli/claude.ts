// Adds hue-mcp to Claude Code: the MCP server for this user, and a copy of the skills.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

function claude(...args: string[]): { ok: boolean; missing: boolean; output: string } {
  // On Windows the command is a script, which needs a shell and so our own quoting.
  const windows = process.platform === 'win32'
  const run = spawnSync('claude', windows ? args.map((a) => `"${a}"`) : args, { shell: windows, encoding: 'utf8' })
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`
  return { ok: run.status === 0, missing: !!run.error || (windows && /not recognized/.test(output)), output }
}

/** Returns anything the user needs to know; empty when all went well. */
export function addToClaude(): string[] {
  const problems: string[] = []
  const cli = fs.realpathSync(process.argv[1])
  const added = claude('mcp', 'add', '--scope', 'user', 'hue', '--', 'node', cli, 'mcp')
  if (added.missing) problems.push(`The claude command wasn't found. Run this yourself: claude mcp add --scope user hue -- node "${cli}" mcp`)
  else if (!added.ok && !/already exists/.test(added.output)) problems.push(`Claude Code didn't accept the server: ${added.output.trim()}`)
  else if (!added.ok && !claude('mcp', 'get', 'hue').output.includes(cli)) problems.push('Claude Code already has a different server called "hue", so it was left alone.')

  const from = path.join(path.dirname(cli), '..', '.claude', 'skills')
  const to = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'skills')
  for (const skill of fs.readdirSync(from)) {
    const existing = path.join(to, skill, 'SKILL.md')
    // Replace an older copy of ours, but never someone else's skill.
    if (fs.existsSync(existing) && !fs.readFileSync(existing, 'utf8').includes('hue-mcp')) problems.push(`You already have a different skill called "${skill}", so it was left alone.`)
    else fs.cpSync(path.join(from, skill), path.join(to, skill), { recursive: true })
  }
  return problems
}
