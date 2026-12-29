// Bundles the server and command line into dist/cli.js. The UI is built separately by Vite into dist/ui.
import { build } from 'esbuild'
import { chmodSync, readFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))

await build({
  entryPoints: ['src/cli/index.ts'],
  outfile: 'dist/cli.js',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  packages: 'external',
  define: { __VERSION__: JSON.stringify(version) },
  banner: { js: '#!/usr/bin/env node' }
})
chmodSync('dist/cli.js', 0o755)
