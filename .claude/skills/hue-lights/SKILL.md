---
name: hue-lights
description: Control Philips Hue lights and scenes through hue-mcp - turn lights or rooms on and off, set brightness, color or white temperature, start effects, apply scenes, and create, edit or delete scenes and smart scenes. Use whenever the user wants to change their Hue lights or scenes.
---

# Hue lights and scenes

## The one rule: show from → to, get a yes, then apply

1. **Plan.** `plan_change` changes nothing and returns every light affected, from → to, with notes.
2. **Ask.** Show that as a short table in plain words ("Desk lamp: off → on, 40%, 2700K"), with the
   notes. Wait for a clear yes. A different plan needs a new yes.
3. **Apply.** `apply_plan` with the plan's id. Tell the user what actually changed, and point out
   anything that differs from the plan.

Changes that belong together go in one plan as several operations. Read the current state first with
`get_status` or `get_resource`; don't rely on what it was earlier.

## Lights and rooms

`{"action":"update","target":"light/Desk lamp","body":{"on":true,"brightness":40,"kelvin":2700}}`

Targets: `light/Name`, `room/Name`, `zone/Name`, or `bridge_home/All lights`.

| Want | Body |
|---|---|
| On or off | `{"on":true}` |
| Brightness, 1–100 | `{"brightness":40}` |
| White, 2000 (warm) – 6500 (cool) | `{"kelvin":2700}` |
| Color | `{"hex":"#ff8800"}` |
| Fade | add `"dynamics":{"duration":2000}` (milliseconds) |
| Effect | `{"effects":{"effect":"candle"}}`, `"no_effect"` to stop; the light's `effects.effect_values` lists them |
| Gradual sunrise or sunset | `{"timed_effects":{"effect":"sunrise","duration":900000}}` |

Include `"on":true` when setting a look on a light that may be off. A light switched on without a look
comes back the way it last was, which may not match the running smart scene.

## Scenes

- **Apply:** update `scene/<id>` with `{"recall":{"action":"active"}}`.
- **Create:** type `scene`, body `{"metadata":{"name":"…"},"group":{"rid":"<room or zone id>","rtype":"room"},"actions":[{"target":{"rid":"<light id>","rtype":"light"},"action":{"on":true,"brightness":40,"kelvin":2200}}]}`.
  It must include **every** light in its group; give a light `{"on":false}` to keep it dark. Names
  are at most 32 characters.
- **Edit:** read it, change what's needed, and send the whole `actions` list back.
- Scene names repeat between rooms, so use ids when a name is refused as ambiguous.

## Smart scenes

A smart scene moves through ordinary scenes over the day. `week_timeslots` holds, per set of weekdays,
slots with a `start_time` (`{"kind":"time","time":{"hour":8,"minute":0,"second":0}}` or
`{"kind":"sunset"}`) and a target scene. `transition_duration` is the fade in milliseconds.

- Start or stop with `{"recall":{"action":"activate"}}` or `"deactivate"`.
- Creating one starts it right away, and editing a running one applies its current scene again.
- **Turning its lights off ends it.** It doesn't resume when they come back on; something has to
  start it again, such as a scheduled automation or a switch button.
- To change a look, edit the scene in the slot rather than the smart scene.

## Backups

Anything edited or deleted is backed up first, and pairing saves a full backup. `list_backups` shows them;
`plan_restore` previews putting one back, with `item` (`"scene/<name>"`) to take one thing out of a full
backup. Before a big rework, call `create_backup`.
