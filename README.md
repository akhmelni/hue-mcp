# hue-mcp

Tell your AI assistant how you want your Philips Hue lights to work, and see exactly what will change
before it happens.

> "Make the daytime light warmer." · "Turn the office off when it's bright enough, and back on if it
> gets gloomy." · "Hold button 1 to turn everything off except the bedroom lamp."

hue-mcp is an [MCP](https://modelcontextprotocol.io) server that talks directly to your Hue Bridge
over your local network. It also has a command line and an optional browser UI.

- **Preview first.** Every change is planned as from → to, listing each light it affects. Applying it
  is a separate step, and it's refused if the bridge changed in between.
- **Backups.** Your whole setup is saved when you connect, and each scene, automation, switch and sensor
  rule again before it's changed or deleted. Restore everything, or just one thing.
- **More than on and off.** Scenes, time-of-day smart scenes, wake-up and bedtime fades, schedules, and
  what each switch button does.
- **Light sensor rules.** Lights that follow how bright the room is, using the sensor in a Hue motion
  sensor.

Automations and rules run on the bridge itself, so they keep working with your computer off.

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

## Browser UI

Ask Claude to open it, or run:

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

## Tools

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
