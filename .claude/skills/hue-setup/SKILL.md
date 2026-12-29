---
name: hue-setup
description: Connect hue-mcp to a Philips Hue Bridge - find the bridge, pair with its link button and check the connection. Use when the Hue tools say no bridge is set up, the bridge can't be reached, or its certificate changed.
---

# Hue setup

If the Hue tools aren't available at all, or this is a first install, follow "Setting it up" in the
hue-mcp folder's `CLAUDE.md` instead. The steps below are for connecting a bridge through the tools.

Say very little: one short line at a time, no lists or explanations.

1. Call `get_status`. If it lists lights, it's already set up.
2. Call `find_bridges` for the bridge's address. If it finds none, ask the user for it: it's in the
   Hue app under the bridge's settings.
3. **Ask the user to press the round link button on top of the bridge**, then call `pair_bridge`
   with the address. It waits up to 40 seconds. You can't press the button for them.
4. Pairing also saves a full backup of the current setup. If it didn't say so, call `create_backup`.
5. Call `get_status` again and finish in a line or two: how many rooms and lights, and that it's backed up.

The key is saved in `~/.hue-mcp/config.json`. Never show it to the user or commit it.

## When it doesn't connect

- **"No route to host" on a Mac:** macOS may be blocking the app from the local network. The user can
  allow it in System Settings → Privacy & Security → Local Network.
- **"The bridge's certificate changed":** either the bridge was replaced or reset, or something else
  is answering at its address. Ask the user which before pairing again.
- **The bridge moved to a new address:** pair again, and suggest a fixed address in the router.
