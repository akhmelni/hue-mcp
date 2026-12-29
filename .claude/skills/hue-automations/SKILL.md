---
name: hue-automations
description: Create, edit, pause or delete Philips Hue automations through hue-mcp - wake-up fades, go-to-sleep fades, scheduled scenes and timers. Use when the user wants lights to do something at a time of day, on certain days, or after a countdown. For reacting to how bright a room is, use hue-sensors.
---

# Hue automations

Automations are `behavior_instance` resources. The bridge runs them itself, so they work with the
computer off, and they show in the Hue app. Follow the plan → ask → apply rule from `hue-lights`, and
describe changes in plain words: "Weekday wake-up: 7:00 → 6:30 AM, fade 30 → 20 min".

- **See them:** `get_status` lists them; `get_resource` with type `behavior_instance` and a name gives the details.
- **Pause or resume:** update with `{"enabled":false}` or `true`.
- **Edit:** read it, change the `configuration`, and send the **whole** configuration back.
- **Check for clashes:** two automations, a sensor rule and a smart scene can all act on the same lights.
  Before adding one, look at what already runs at that time and tell the user about overlaps.

## Creating one

Type `behavior_instance`, body
`{"script_id":"<id>","enabled":true,"metadata":{"name":"…"},"configuration":{…}}`

- `where`: `[{"group":{"rid":"<room, zone or bridge_home id>","rtype":"room"}}]`
- `when`: `{"time_point":{"type":"time","time":{"hour":7,"minute":0}},"recurrence_days":["monday","tuesday"]}`
- Durations: `{"seconds":1800}`

| Type | script_id | Required configuration | Optional |
|---|---|---|---|
| Wake up (fade **ends** at the time) | `ff8957e3-2eb9-4699-a0c8-ad2cb3ede704` | `where`, `when`, `fade_in_duration` | `style`: `sunrise` or `basic`; `end_brightness` 1–100; `turn_lights_off_after` |
| Go to sleep (fade **starts** at the time) | `7e571ac6-f363-42e1-809a-4cbf6523ed72` | `where`, `when`, `fade_out_duration`, `end_state`: `turn_off` or `nightlight` | `style`: `sunset` or `basic` |
| Schedule (scene at a time) | `7238c707-8693-4f19-9095-ccdc1444d228` | `where`, `what`, `when_extended` | see below |
| Timer (scene after a countdown) | `e73bc72d-96b1-46f8-aa57-729861f80c78` | `where`, `what`, `duration` | |

- Schedule `when_extended`: `{"start_at":{"time_point":{"type":"time","time":{"hour":7,"minute":0}}},"recurrence_days":[...]}`;
  leave out `recurrence_days` for a one-off; add `"end_at":{"time_point":...}` for an end time.
- `what` (schedule, timer): `[{"group":{...},"recall":{"rid":"<scene id>","rtype":"scene"}}]`, one entry per group in `where`.
- Unknown keys are rejected, and enum values are checked, so a validation error names the field
  (`#/style` and so on): fix that field rather than guessing others.
- Not supported (confirmed): sunset/sunrise-relative times in schedules, and a schedule step that
  only turns lights off — use a go-to-sleep automation for that.

A timer starts counting when it is enabled.
