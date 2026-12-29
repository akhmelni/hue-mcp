---
name: hue-sensors
description: Make Philips Hue lights react to how bright a room is, through hue-mcp, using the light sensor in a Hue motion sensor - turn lights off when it's bright enough, on when it gets dark, and tune what counts as dark or bright. Use when the user mentions a light sensor, daylight, gloomy days, or lights that should follow the brightness.
---

# Light sensor rules

Ordinary Hue automations can't react to light level, but rules on the bridge can. They run with the
computer off. **The Hue app doesn't show them**, so tell the user that, and include them whenever they
ask what turns their lights on or off (`get_status` lists them).

Follow the plan → ask → apply rule from `hue-lights`.

## Set levels from real readings

`get_status` shows the sensor's current reading and its two levels. Placement matters more than lux
charts: a sensor facing away from the window can read low in a bright room. So:

1. Ask the user how the room feels now, and compare that with the reading.
2. If you can, compare readings with the lights on and off. The sensor sees the lights too. If they push
   the reading past the bright level, they would switch themselves off and on in a loop.
3. Set `bright_from` near a reading the user calls bright, and `dark_below` clearly lower, with
   `plan_light_levels`.
4. Expect to adjust after a few days. Say which numbers are guesses.

The sensor saves its battery by reporting about every 5 minutes, so wait for a new reading.

## Rules

`plan_sensor_rule` defines a rule; using an existing name replaces it. A typical pair:

- `{"name":"Bright off","when":"bright","between":{"from":"07:00","to":"16:00"},"lights":["room/Office"],"turn":"off"}`
- `{"name":"Dark on","when":"dark","between":{"from":"07:00","to":"16:00"},"lights":["room/Office"],"turn":"on","brightness":75,"kelvin":2500}`

What to tell the user:

- While a rule applies, it wins over manual changes: lights switched off in a dark room come back on.
  `between` limits when.
- A light left out of the bright rule stays on all day. Leave it out of the dark rule's `watch` too, or
  that rule will never see all its lights off.
- A rule sets a fixed look. It can't start a smart scene, so match the look the smart scene has at that time.
- A fixed-time "lights off" automation in the same hours will fight the rules.

Pause a rule by updating `sensor_rule/Name` with `{"enabled":false}`, or delete `sensor_rule/Name`.
