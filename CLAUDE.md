# hue-mcp

An MCP server, command line and optional browser UI for Philips Hue bridges.

If the user wants to set this up, or `node dist/cli.js status` says there's no bridge, follow
**Setting it up** below. Otherwise use the Hue tools (or the command line) and the skills in
`.claude/skills`.

**Always:** show the user what a change to their lights will do, from → to, and wait for a yes before
applying it. Never print the bridge key or commit it.

## Setting it up

Take the user through this. Do the work yourself and keep them posted in a line or two of plain language;
assume they've never used a terminal. The only things they need to do are answer your questions and press
one button. Skip whatever is already done.

1. **Install what's missing.** You need Git and Node.js 22.12 or later: check `git --version` and
   `node --version`. If one is missing or too old, tell the user what you'd install and how, and install it
   once they agree:
   - **macOS:** `brew install node git` if Homebrew is there. Without it, use the installer from
     nodejs.org, and `xcode-select --install` for Git.
   - **Windows:** `winget install OpenJS.NodeJS.LTS` and `winget install Git.Git`.
   - **Linux:** the distribution's packages, if they offer Node 22.12 or later; otherwise see nodejs.org.

   If they already manage Node with nvm, fnm, Volta or similar, use that. If a step needs a password, give
   the user the command to run themselves. A new install may only be found from a new shell.
2. **Get the code.** If you're not in this folder yet, clone it somewhere it can stay, such as the home
   folder, because the assistant will run it from there. Tell the user where it is.
3. **Install the project's packages.** Run `npm install` in this folder. It also builds the project. Then
   check that `node dist/cli.js --version` works.
4. **Pair with the bridge.** Ask the user to go to their Hue Bridge, the small box plugged into their
   router, and to tell you when they're beside it. Then run `node dist/cli.js pair` and tell them to press
   the big round button on top. It waits 60 seconds; run it again if they miss it.
   - If your messages only reach them once the command ends, have them press the button first, then run it
     within 30 seconds.
   - If it finds no bridge, the address is in the Hue app under the bridge's settings:
     `node dist/cli.js pair <address>`.
   - "No route to host" on a Mac means this app needs permission: System Settings → Privacy & Security →
     Local Network.
5. **Check the backup.** Pairing also saves a full backup of their rooms, scenes, automations and switches.
   Make sure it printed "Backed up", or run `node dist/cli.js backup`. Tell the user what was saved and
   that you can put any of it back later.
6. **Connect it to Claude Code.** Ask whether they want to control their lights from any folder or only
   this one.
   - **Any folder:** run `claude mcp add --scope user hue -- node "<full path to this folder>/dist/cli.js" mcp`,
     and copy the folders in `.claude/skills` to `~/.claude/skills`. Don't overwrite a skill of theirs with
     the same name; ask.
   - **Only this folder:** nothing to do. `.mcp.json` sets it up, and Claude Code asks to approve it next time.

   For Claude Desktop or another MCP client, see "Other assistants" in `README.md`.
7. **Show them it works.** Run `node dist/cli.js status` and describe their home in a few lines: rooms, what's
   on, and what runs automatically. Point out anything that looks wrong, such as two automations that
   clash. Then suggest two or three things to try that suit their setup, and mention `node dist/cli.js ui` for
   a visual view. Don't change any lights during setup unless they ask.
8. **Finish.** The Hue tools appear in a new Claude Code session, so ask them to start one. Until then you
   can carry on with the command line: it does the same things, previewing unless you add `--apply`.

**Updating later:** `git pull`, then `npm install`, then copy the skills again if they were copied.

## Working on the code

- `src/core` holds everything about the bridge; `src/mcp`, `src/cli` and `src/ui-server` are thin layers on
  it. `ui` is the browser UI.
- `npm test` builds and runs the tests against a pretend bridge (`test/fake-bridge.mjs`). It needs
  `openssl`. `npm run typecheck` checks types. When you learn a quirk of the real bridge, add it there.
- Every change to the bridge goes through `makePlan` and `applyPlan` in `src/core/changes.ts`. The UI is the
  one exception, since the user makes those changes by hand.
- Don't test against a real bridge without the user's OK. Reading and previewing are fine.
