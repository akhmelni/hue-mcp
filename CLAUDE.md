# hue-mcp

An MCP server, command line and optional browser UI for Philips Hue bridges.

If the user wants to set this up, or `node dist/cli.js status` says there's no bridge, follow
**Setting it up** below before saying anything else. Otherwise use the Hue tools (or the command line) and the skills in
`.claude/skills`.

**Always:** show the user what a change to their lights will do, from → to, and wait for a yes before
applying it. Never print the bridge key or commit it.

## Setting it up

Follow `.claude/skills/hue-setup/SKILL.md` exactly. It's a guided, four-step script: say its lines and nothing
more.

**Updating later:** `git pull`, then `npm install`, then copy the skills again if they were copied.

## Working on the code

- `src/core` holds everything about the bridge; `src/mcp`, `src/cli` and `src/ui-server` are thin layers on
  it. `ui` is the browser UI.
- `npm test` builds and runs the tests against a pretend bridge (`test/fake-bridge.mjs`). It needs
  `openssl`. `npm run typecheck` checks types. When you learn a quirk of the real bridge, add it there.
- Every change to the bridge goes through `makePlan` and `applyPlan` in `src/core/changes.ts`. The UI is the
  one exception, since the user makes those changes by hand.
- Don't test against a real bridge without the user's OK. Reading and previewing are fine.
