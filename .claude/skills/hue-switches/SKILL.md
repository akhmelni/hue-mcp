---
name: hue-switches
description: Read or remap Philips Hue switches and dials (e.g. the Hue tap dial switch) through hue-mcp - what each button press or hold does, what the dial dims. Use when the user wants to change what a physical Hue button or dial does.
---

# Hue switches and dials

A switch's behavior lives in one `behavior_instance` whose `configuration.device` is the switch.
`get_status` prints what every button does in plain words.

## Safety rules

1. **Only ever update the existing configuration.** The bridge keeps one per device: creating another
   silently replaces it, and deleting that one leaves the switch with nothing. `plan_change` refuses this.
2. **Send the whole configuration back**, every button included. Start from a fresh `get_resource`,
   change only what the user asked for, and leave the rest exactly as it was.
3. Follow the plan → ask → apply rule from `hue-lights`, and describe each control's from → to in plain
   words: "Button 3: Nightlight → cycle Neon > Tropic > Sunset".
4. If something goes wrong, `list_backups` and `plan_restore` put the old configuration back.

## Configuration shape

```json
{
  "device": {"rid": "<device id>", "rtype": "device"},
  "model_id": "RDM002",
  "buttons": {
    "<button id>": {
      "where": [{"group": {"rid": "<room/zone/bridge_home id>", "rtype": "room"}}],
      "on_short_release": { ...press action... },
      "on_long_press": { ...press action... }
    }
  },
  "rotaries": {
    "<relative_rotary id>": {
      "where": [{"group": {...}}],
      "on_dim_on": {"recall_single": [{"action": "last_on"}]},
      "on_dim_off": {"action": "all_off"}
    }
  }
}
```

Button ids map to the physical buttons through each `button` resource's `metadata.control_id`
(1–4; on the tap dial, the number of dots).

Press actions (both `on_short_release`, required, and `on_long_press`, optional):

| Behavior | Value |
|---|---|
| One scene; optionally off when pressed again | `{"recall_single_extended":{"actions":[{"action":{"recall":{"rid":"<id>","rtype":"scene"}}}],"with_off":{"enabled":true}}}` (rtype may be `smart_scene`) |
| Cycle scenes, one per press (up to 6) | `{"scene_cycle_extended":{"slots":[[<recall>],[<recall>]],"with_off":{"enabled":false}}}` |
| Scene by time of day | `{"time_based_extended":{"slots":[{"start_time":{"hour":7,"minute":0},"actions":[<recall>]}],"with_off":{"enabled":true}}}` |
| Lights off in `where` / whole home off / nothing | `{"action":"all_off"}` / `{"action":"home_off"}` / `{"action":"do_nothing"}` |

where `<recall>` is `{"action":{"recall":{"rid":"<scene id>","rtype":"scene"}}}`.

Dial: `on_dim_on` is `{"recall_single":[{"action":"last_on"}]}` or a scene recall
`{"recall_single":[<recall>]}`; `on_dim_off` must stay `{"action":"all_off"}`. "Hold to dim"
(`on_repeat`) isn't supported. A button may recall a scene from a different group than its `where`.
