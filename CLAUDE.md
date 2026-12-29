# hue-mcp

An MCP server, command line and optional browser UI for Philips Hue bridges.

If the user wants to set this up, or `node dist/cli.js status` says there's no bridge, follow
**Setting it up** below. Otherwise use the Hue tools (or the command line) and the skills in
`.claude/skills`.

**Always:** show the user what a change to their lights will do, from → to, and wait for a yes before
applying it. Never print the bridge key or commit it.

## Setting it up

**Say very little.** The user wants working lights, not a report. Between steps, say nothing or one short
line. No lists, headings, version numbers, file paths or explanations of what comes next. Ask one question at
a time, only when you need the answer. Skip whatever is already done.

1. **Install what's missing.** You need Git and Node.js 22.12 or later. If both are there, don't mention
   it. If not, ask in one line ("You need Node.js. OK if I install it?"), then:
   - **macOS:** `brew install node git` if Homebrew is there. Without it, use the installer from
     nodejs.org, and `xcode-select --install` for Git.
   - **Windows:** `winget install OpenJS.NodeJS.LTS` and `winget install Git.Git`.
   - **Linux:** the distribution's packages, if they offer Node 22.12 or later; otherwise see nodejs.org.

   If they already manage Node with nvm, fnm, Volta or similar, use that. If a step needs a password, give
   the user the command to run themselves. A new install may only be found from a new shell.
2. **Get the code.** If you're not in this folder yet, clone it somewhere it can stay, such as the home
   folder, because the assistant will run it from there.
3. **Install the project's packages.** Run `npm install` in this folder. It also builds the project.
4. **Pair with the bridge.** Don't ask if they're ready. Say only this, then straight away run
   `node dist/cli.js pair` in the background:

   > Press the round button on top of your Hue Bridge. I'll wait.

   It waits 5 minutes and also saves a full backup. Carry on by yourself when it finishes. Only if there's a
   problem:
   - Time ran out: say so in one line and run it again.
   - No bridge found: ask for its address, which is in the Hue app under the bridge's settings, and run
     `node dist/cli.js pair <address>`.
   - Can't reach the bridge on a Mac: this app needs permission in System Settings → Privacy & Security →
     Local Network.
   - It didn't print "Backed up": run `node dist/cli.js backup`.
5. **Connect it to Claude Code.** Don't ask about this, just make it work everywhere: run
   `claude mcp add --scope user hue -- node "<full path to this folder>/dist/cli.js" mcp`, and copy the
   folders in `.claude/skills` to `~/.claude/skills`. If they already have a different skill with the same
   name, leave theirs alone and say so at the end.

   If they asked for this folder only, skip this step: `.mcp.json` covers it. For Claude Desktop or another
   MCP client, see "Other assistants" in `README.md`.
6. **Finish.** Run `node dist/cli.js status`, then end with about this much, using their real rooms:

   > You're connected: 4 rooms, 12 lights, and your setup is backed up. Start a new session and try "dim the
   > living room to 30%".

   Add one line only if something looks wrong, such as two automations that clash. Don't change any lights
   during setup unless they ask. If they want to carry on in this session, use the command line: it does the
   same things, previewing unless you add `--apply`.

**Updating later:** `git pull`, then `npm install`, then copy the skills again if they were copied.

## Working on the code

- `src/core` holds everything about the bridge; `src/mcp`, `src/cli` and `src/ui-server` are thin layers on
  it. `ui` is the browser UI.
- `npm test` builds and runs the tests against a pretend bridge (`test/fake-bridge.mjs`). It needs
  `openssl`. `npm run typecheck` checks types. When you learn a quirk of the real bridge, add it there.
- Every change to the bridge goes through `makePlan` and `applyPlan` in `src/core/changes.ts`. The UI is the
  one exception, since the user makes those changes by hand.
- Don't test against a real bridge without the user's OK. Reading and previewing are fine.
