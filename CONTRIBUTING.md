# Contributing

Thanks for helping. Bug reports, fixes and reports from devices we haven't tried are all welcome. For a
bigger change, open an issue first so we can agree on the approach.

```bash
npm install          # also builds
npm test             # runs against a pretend bridge, so you don't need any lights (needs openssl)
npm run typecheck
```

`src/core` holds everything about the bridge. The MCP server (`src/mcp`), command line (`src/cli`) and
UI server (`src/ui-server`) are thin layers on top, and `ui` is the browser UI.

What we care about:

- **People see a change before it happens.** Every change to a bridge goes through `makePlan` and
  `applyPlan`, so it's previewed, checked and backed up. The UI is the exception: there, people make the
  change by hand.
- **Quirks become tests.** Hue's behavior isn't fully documented. When you find something surprising, teach
  it to `test/fake-bridge.mjs` and add a test.
- **Plain words.** Messages say what happened and what to do next.
- **Small.** Two runtime dependencies. Adding a third needs a good reason.

Before you post logs or test data, remove your bridge key, addresses and anything about your home.
