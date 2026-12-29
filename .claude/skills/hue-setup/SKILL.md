---
name: hue-setup
description: Guided setup for hue-mcp, step by step - install it, connect to the Philips Hue Bridge, back everything up and try a first change. Use when the user wants to set up or reconnect their Hue lights, or when the Hue tools say no bridge is set up, the bridge can't be reached, or its certificate changed.
---

# Guided Hue setup

A script in four steps. The user always knows which step they're on and what, if anything, they need to do.

**How to run it**

- Say the lines in quote blocks word for word, filling in the [brackets]. Add nothing else: no plans,
  summaries, file paths, version numbers or commands.
- **End your turn where it says "Stop here".** Some apps show only the last message of a turn in full and
  shorten whatever comes before a command or a question card. So the lines that matter are always the last
  thing you say, with no command, tool or question card after them.
- **Keep the window tidy.** Every command you run shows up in it, so run only the ones below, joined as
  shown, and don't look around or double-check in between. Give each a plain description, such as "Install
  hue-mcp" or "Connect to the bridge".
- One step at a time, in order. Don't mention later steps.
- If something fails, say what to do about it in one line, fix what you can, and carry on from the same step.
- Never show or commit the bridge key. Don't change any lights before step 4.

If hue-mcp is installed and only the bridge connection is broken, go straight to **Reconnecting**.

## Step 1: Install

> **Step 1 of 4 · Install**
> Getting hue-mcp ready. This takes about a minute, and you don't need to do anything.

Run one command: `cd <the hue-mcp folder> && git --version && node --version && npm install --silent`. The folder
has to stay where it is, so if it was cloned somewhere temporary, move it to the home folder first. `npm
install` also builds it.

It needs Git and Node.js 22.12 or later. If one is missing or too old, ask: "You need Node.js, a free tool this
runs on. Install it?" (**Install it** / **Not now**). Then:

- **macOS:** `brew install node git` if Homebrew is there. Otherwise the installer from nodejs.org, and
  `xcode-select --install` for Git.
- **Windows:** `winget install OpenJS.NodeJS.LTS` and `winget install Git.Git`.
- **Linux:** the distribution's packages if they're new enough, otherwise see nodejs.org.

If they use nvm, fnm, Volta or similar, use that. If a password is needed, give them the one command to run
themselves. A new install may only be found from a new shell.

## Step 2: Connect

First run `node dist/cli.js setup` from the hue-mcp folder, in the background. It waits 5 minutes for the button,
then does the rest by itself: it saves a full backup, adds hue-mcp and its skills to Claude Code, and prints
their home. Then say this, leaving out the last line if they're not on a Mac:

> **Step 2 of 4 · Connect your bridge**
> 👉 Press the big round button on top of your Hue Bridge. I'll notice when you do.
>
> If your Mac asks about finding devices on your network, click **Allow**.

**Stop here.** You're called back when the command finishes, so don't wait, check on it or run anything else.
(If your app can't call you back, say the lines first and run the command normally, with a 6 minute limit.)

If there's a problem:

- **Time ran out:** run it again, then say "I didn't catch that. Press it once more."
- **No bridge found:** "I can't find your bridge. What's its IP address? It's in the Hue app, in the bridge's
  settings." Then run `node dist/cli.js setup <address>`.
- **Can't reach it, on a Mac:** "Your Mac is blocking this app. Turn it on in System Settings → Privacy &
  Security → Local Network, then tell me."

## Steps 3 and 4: Back up, then try it

When the command finishes, read what it printed and say all of this in one message. Copy the home exactly as
printed, from "🏠 Your home" to the end, with every table. It's the best part, so never shorten or describe it.

> **Step 3 of 4 · Back up**
> ✓ Connected, and your current setup is saved: [what the "Backed up" line says]. I can put any of it back
> later. I've also added myself to Claude Code, so you can ask from any folder.
>
> **Step 4 of 4 · Try it**
> Here's what you have now:
>
> [the home, exactly as printed]
>
> **What do you want to try first?**
> 1. [A quick one, such as "Dim the living room to 30%"]
> 2. [A bigger one they don't have yet, such as "Lights that follow the day" or "A gentle wake-up light"]
> 3. Open the visual view, where you can drag sliders and pick colors

If the command printed a line starting with "note:", add it to step 3 in one plain line. Use their own room
names in the choices.

**Stop here** and wait for their answer. Then do what they pick:

- **A change:** run it without `--apply`, then show the from → to as a small table ending with "Do it?" and stop
  again. Add `--apply` only after a clear yes. For anything bigger than a quick one, read the matching skill in
  `.claude/skills` first. Use the command line, because the Hue tools only appear in a new session.
- **The visual view:** run `node dist/cli.js ui` in the background.

For Claude Desktop or another assistant, use `pair` instead of `setup` in step 2, show `node dist/cli.js home`
here, then see "Other assistants" in `README.md`.

## The end

> 🎉 **You're all set.** Start a new session any time, and just say what you want your lights to do.

If you noticed a real problem, such as two automations that clash, add one line offering to fix it.

## Reconnecting

For when hue-mcp was working before, or its tools are here but no bridge is set up. Use the Hue tools:

1. `find_bridges` gets the address. If it finds none, ask for it as in step 2.
2. Say "👉 Press the big round button on top of your Hue Bridge, then tell me." Then call `pair_bridge`, which
   waits up to 40 seconds and saves a backup.
3. `get_status`, then say "✓ Connected again. I can see [12] lights."

If it says **the bridge's certificate changed**, first ask "Did you replace or reset your bridge?" If they
didn't, stop: something else may be answering at that address.

If the bridge keeps moving to a new address, suggest giving it a fixed one in the router.
