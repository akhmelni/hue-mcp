# hue-mcp

**Control your Philips Hue lights by talking to Claude.** Say what you want in your own words. Claude works
out the details, shows you what will change, and does it once you say yes.

## What it does

**See the change before it happens.** Claude shows you a from → to, like this, and waits for your OK:

| Light | Now | After |
|---|---|---|
| Desk lamp | off | on, 40%, warm white |
| Ceiling | on, 100% | on, 60% |

**Open a visual view.** Say "open the Hue UI", and a page opens in your browser with all your rooms, scenes,
automations and switches. You can use sliders and color wheels there, edit scenes, and choose what each switch
button does. Changes you make there happen straight away. There's no app to install: it runs on your computer
while you need it.

**Undo things.** Your whole setup is backed up when you first connect, and again piece by piece before each
edit. Say "put my evening scene back how it was".

Schedules and other automations are saved on your Hue Bridge, so they keep working when your computer is off.
The Hue app keeps working too.

## Things to ask

**Right now**
- "Turn off everything except the bedroom lamp."
- "Dim the living room to 30% and make it cozy."

**Scenes**
- "Make a movie night scene for the living room: very dim, deep orange."
- "My evening scene is too bright. Make it warmer and dimmer."

**Through the day**
- "Set up my lights to follow the day: bright in the morning, golden at sunset, dim red late at night."
- "Wake me up at 6:30 on weekdays with a slow, reddish light."
- "Fade everything out over 15 minutes at 10:15 on weeknights."

**Switches**
- "What does each button on my switch do?"
- "When I hold button 1, turn the whole house off."
- "Make button 3 go through my party scenes."

**Light sensor** (built into Hue motion sensors)
- "Turn the lights off when the living room is bright enough, and back on if it gets gloomy."
- "The lights came on too early today. Adjust it."

**Finding out**
- "What will my lights do today?"
- "Why did my lights just turn off?"
- "Do any of my automations clash?"

*Unofficial. Not affiliated with or endorsed by Signify or Philips Hue.*

## Set it up with Claude

You need a Hue Bridge and [Claude Code](https://claude.com/claude-code), on a computer on the same network
as the bridge. Open Claude Code and paste this:

```
Set up https://github.com/akhmelni/hue-mcp for me. Clone it, then follow the setup steps in its CLAUDE.md.
```

Claude does the rest with you. It:

1. installs anything that's missing, such as Node.js, after asking you
2. downloads and builds hue-mcp
3. connects to your bridge, asking you to press the round button on top of it
4. **saves a backup of your current setup**: rooms, scenes, automations and switches
5. connects itself to your lights, and shows you what it found

Then start a new session and ask something like "what are my lights doing?" or "make the evenings warmer".

If you change your mind about anything, ask Claude to restore it from the backup.

<details>
<summary><strong>Set it up by hand</strong></summary>

You need Git and [Node.js](https://nodejs.org) 20 or later. hue-mcp isn't on npm, so build it from source:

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

## The visual view

Ask Claude to open the Hue UI, or run:

```bash
hue-mcp ui
```

This opens a page for lights, scenes, automations and switches, and runs until you press Ctrl+C. Only
the browser it opened on your computer can use it. Changes you make there happen straight away, without
the preview step. It doesn't show light sensor rules yet; use `hue-mcp status` for those.

## Command line

If Claude set this up, the command is `node dist/cli.js` in the hue-mcp folder; run `npm link` there to get the
shorter `hue-mcp`.

```bash
hue-mcp status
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

## Development

```bash
npm test             # builds, then tests against a pretend bridge; no lights involved (needs openssl)
npm run typecheck
```

`src/core` holds everything about the bridge. The MCP server, command line and UI are thin layers on top.

## License

[MIT](LICENSE)
