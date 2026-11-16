// Medusa 2.22.7's strict yargs parser drops arguments after `--`.
// Carry the argv array as one positional argument, without shell interpolation.
const { spawnSync } = require('node:child_process')
const { resolve } = require('node:path')
const encoded = Buffer.from(JSON.stringify(process.argv.slice(2))).toString('base64url')
const result = spawnSync(process.execPath, [resolve('node_modules/@medusajs/cli/cli.js'), 'exec', './src/scripts/import-products.ts', 'myfy-argv-' + encoded], { stdio: 'inherit' })
process.exitCode = result.status ?? 1
