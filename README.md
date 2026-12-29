# hue-mcp

[![CI](https://github.com/akhmelni/hue-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/akhmelni/hue-mcp/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**Control your Philips Hue lights by talking to Claude.** Say what you want in your own words. Claude works
out the details, shows you what will change, and does it once you say yes.

Paste this into Claude Code to set it up:

```
Set up https://github.com/akhmelni/hue-mcp for me. Clone it, then follow its hue-setup skill exactly.
```

These are real conversations, trimmed, with the details changed.

### "Make my days warmer"

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/warmer-days-dark.png">
  <img src="docs/warmer-days-light.png" width="640" alt="The user asks what their lights are like through the day and Claude lists each scene with its time, color and brightness. They ask for a warmer day, Claude shows 3000K changing to 2600K, and makes the change after they say yes.">
</picture>

### "Turn them off when it's bright, unless it's stormy"

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/stormy-days-dark.png">
  <img src="docs/stormy-days-light.png" width="640" alt="The user asks for lights that go off when it is bright and come back on when it gets stormy. Claude proposes two rules using a light sensor, leaves the plant light out when asked, and creates them after a yes.">
</picture>

### "Why did my lights just turn off?"

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/why-did-they-go-off-dark.png">
  <img src="docs/why-did-they-go-off-light.png" width="640" alt="The user says their lights switched off while it is still dark. Claude finds an old automation that caused it, offers to turn the lights on and pause the automation, and does both after a yes.">
</picture>

## What you get

- **You see every change first.** Claude shows you what will change and waits for your OK.
- **You can undo things.** Your whole setup is backed up when you first connect, and each thing is saved again
  before it's edited. Say "put my evening scene back how it was".
- **It keeps working without Claude.** Schedules, sensor rules and switches live on your Hue Bridge, so they
  run when your computer is off. The Hue app keeps working too.

## Things to ask

| For | Say something like |
|---|---|
| 💡 **Lights** | "Turn off everything except the bedroom lamp." |
| 🎬 **Scenes** | "Make a movie night scene for the living room: very dim, deep orange." |
| 🌅 **All day** | "Set up my lights to follow the day: bright in the morning, golden at sunset, dim red late at night." |
| ⏰ **Wake up** | "Wake me up at 6:30 on weekdays with a slow, reddish light." |
| 🔘 **Switches** | "When I hold button 1 on the switch, turn the whole house off." |
| ⛅ **Sensors** | "Turn the lights off when the living room is bright enough, and back on if it gets gloomy." <br> <sub>Needs a Hue motion sensor.</sub> |
| 🔍 **Fixing things** | "Why did my lights just turn off?" <br> "Do any of my automations clash?" |

## Set it up with Claude

You need a Hue Bridge and [Claude Code](https://claude.com/claude-code), on a computer on the same network
as the bridge. Open Claude Code and paste this:

```
Set up https://github.com/akhmelni/hue-mcp for me. Clone it, then follow its hue-setup skill exactly.
```

Claude walks you through four steps:

1. **Install.** It downloads and builds hue-mcp. If Node.js or Git is missing, it asks before installing it.
2. **Connect.** You press the round button on top of your Hue Bridge.
3. **Back up.** It saves your current rooms, scenes, automations and switches, and adds hue-mcp and its skills
   to your Claude Code settings, so you can ask from any folder.
4. **Try it.** It shows you what you have now, and you pick something to try.

<details>
<summary><strong>Set it up by hand</strong></summary>

You need Git and [Node.js](https://nodejs.org) 22.12 or later. hue-mcp isn't on npm, so build it from source:

```bash
git clone https://github.com/akhmelni/hue-mcp.git
cd hue-mcp
npm install
npm link
hue-mcp pair
```

`npm link` makes the `hue-mcp` command available everywhere. `pair` asks you to press the button on the
bridge, then saves a backup. Then connect Claude Code:

```bash
claude mcp add --scope user hue -- hue-mcp mcp
```

[`.claude/skills`](.claude/skills) teaches Claude the details of scenes, automations, switches and sensors.
The skills load by themselves inside this folder; copy them to `~/.claude/skills` to use them anywhere.

</details>

<details>
<summary><strong>Other assistants</strong></summary>

Claude Desktop and other MCP clients take a configuration like this, with the full path to where you
cloned it:

```json
{ "mcpServers": { "hue": { "command": "node", "args": ["/full/path/to/hue-mcp/dist/cli.js", "mcp"] } } }
```

</details>

**Keep the confirmation prompt on for `apply_plan`.** The server can't tell who approved a change, so that
prompt is your final check. The tools that look things up or preview changes are safe to always allow.

## Optional: a visual view

You can do everything by talking, but there's also a UI for when you'd rather drag a slider or pick a color.
There's no app to install: it opens in your browser and runs on your computer while you need it.

![The optional UI: rooms, scenes and lights, with a color wheel open for one lamp](docs/ui.png)

Ask Claude to "open the Hue UI", or run:

```bash
hue-mcp ui
```

It covers lights, scenes, automations and switches, and runs until you press Ctrl+C. Only
the browser it opened on your computer can use it. Changes you make there happen straight away, without
the preview step. It doesn't show light sensor rules yet; use `hue-mcp status` for those.

## Command line

If Claude set this up, the command is `node dist/cli.js` in the hue-mcp folder; run `npm link` there to get the
shorter `hue-mcp`.

```bash
hue-mcp home                                                                    # your home, in short
hue-mcp status                                                                  # everything, in detail
hue-mcp set room/Kitchen '{"on":true,"brightness":60,"kelvin":2700}'            # shows from → to
hue-mcp set room/Kitchen '{"on":true,"brightness":60,"kelvin":2700}' --apply    # does it
hue-mcp backup                                                                  # saves everything
hue-mcp help
```

## Under the hood

hue-mcp is an [MCP](https://modelcontextprotocol.io) server: it gives an AI assistant these tools, and talks
directly to your bridge over your local network. A change is refused if the bridge changed after you were
shown the preview.

| Tool | What it does |
|---|---|
| `get_status` | Lights, scenes, automations, switches and sensors at a glance |
| `get_resource` | Lists resources, or shows one in full |
| `plan_change` | Previews changes to lights, scenes, automations and switches |
| `plan_sensor_rule`, `plan_light_levels` | Previews light sensor rules, and what counts as dark or bright |
| `create_backup` | Saves everything on the bridge to a file on your computer |
| `list_backups`, `plan_restore` | Finds a backup and previews putting all or part of it back |
| `apply_plan` | Makes a previewed change |
| `find_bridges`, `pair_bridge` | Sets up the bridge |

## Privacy and security

- **What leaves your network:** hue-mcp sends nothing out, except that finding a bridge asks Hue's
  discovery service, `discovery.meethue.com`. `hue-mcp pair <ip>` skips that. Your AI assistant does
  see what the tools return, such as light, room and automation names.
- **What is saved:** the bridge key, its certificate fingerprint and backups, in `~/.hue-mcp`. On
  macOS and Linux only your user can read them. Anyone with the key can control your lights.
- **Certificate:** the bridge's certificate is remembered the first time. If a different one answers
  later, nothing is sent.
- `HUE_BRIDGE_IP` and `HUE_APP_KEY` override the saved bridge, and `HUE_MCP_HOME` moves the folder.

## Troubleshooting

- **"No route to host" on a Mac:** allow the app you're running it from (Terminal, or your MCP client)
  in System Settings → Privacy & Security → Local Network.
- **"The bridge's certificate changed":** if you replaced or reset the bridge, run `hue-mcp pair` again.
  If you didn't, something else may be answering at its address.
- **The bridge got a new address:** pair again, and give it a fixed address in your router.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). You don't need any lights to work on it: the tests use a pretend
bridge.

## License

[MIT](LICENSE). Unofficial: not affiliated with or endorsed by Signify or Philips Hue.
