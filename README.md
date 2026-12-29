# hue-mcp

Tell your AI assistant how you want your Philips Hue lights to work, and see exactly what will change
before it happens.

> "Make the daytime light warmer." · "Turn the office off when it's bright enough, and back on if it
> gets gloomy." · "Hold button 1 to turn everything off except the bedroom lamp."

hue-mcp is an [MCP](https://modelcontextprotocol.io) server that talks directly to your Hue Bridge
over your local network. It also has a command line and an optional browser UI.

- **Preview first.** Every change is planned as from → to, listing each light it affects. Applying it
  is a separate step, and it's refused if the bridge changed in between.
- **Backups.** Scenes, automations, switches and sensor rules are saved before they're changed or
  deleted, and can be restored.
- **More than on and off.** Scenes, time-of-day smart scenes, wake-up and bedtime fades, schedules, and
  what each switch button does.
- **Light sensor rules.** Lights that follow how bright the room is, using the sensor in a Hue motion
  sensor.

Automations and rules run on the bridge itself, so they keep working with your computer off.

*Unofficial. Not affiliated with or endorsed by Signify or Philips Hue.*

## Install

You need [Node.js](https://nodejs.org) 20 or later, and a Hue Bridge on the same network. hue-mcp isn't
on npm yet, so build it from source:

```bash
git clone https://github.com/akhmelni/hue-mcp.git
cd hue-mcp
npm install
npm link
```

`npm link` makes the `hue-mcp` command available everywhere. Then connect it to your bridge, pressing
the round link button on top of it when asked:

```bash
hue-mcp pair
```

## Connect your assistant

**Claude Code:**

```bash
claude mcp add --scope user hue -- hue-mcp mcp
```

**Other MCP clients** (Claude Desktop and others) take a configuration like this. If the client can't
find `hue-mcp`, use `node` as the command and the full path to `dist/cli.js` as the first argument.

```json
{ "mcpServers": { "hue": { "command": "hue-mcp", "args": ["mcp"] } } }
```

Then ask "what are my lights doing?"

The server can't tell who approved a change, so keep your client's confirmation prompt on for
`apply_plan`. Every other tool except `pair_bridge` is read-only, so those are safe to allow.

**Skills.** [`.claude/skills`](.claude/skills) teaches Claude the details of scenes, automations,
switches and sensors. They load automatically inside this folder; copy them to `~/.claude/skills` to use
them anywhere.

## Browser UI

```bash
hue-mcp ui
```

This opens a page for lights, scenes, automations and switches, and runs until you press Ctrl+C. Only
the browser it opened on your computer can use it. Changes you make there happen straight away, without
the preview step. It doesn't show light sensor rules yet; use `hue-mcp status` for those.

## Command line

```bash
hue-mcp status
hue-mcp set room/Kitchen '{"on":true,"brightness":60,"kelvin":2700}'            # shows from → to
hue-mcp set room/Kitchen '{"on":true,"brightness":60,"kelvin":2700}' --apply    # does it
hue-mcp help
```

## Tools

| Tool | What it does |
|---|---|
| `get_status` | Lights, scenes, automations, switches and sensors at a glance |
| `get_resource` | Lists resources, or shows one in full |
| `plan_change` | Previews changes to lights, scenes, automations and switches |
| `plan_sensor_rule`, `plan_light_levels` | Previews light sensor rules, and what counts as dark or bright |
| `list_backups`, `plan_restore` | Finds a backup and previews putting it back |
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
