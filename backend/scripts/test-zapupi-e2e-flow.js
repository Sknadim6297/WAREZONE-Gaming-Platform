/** Run the local ZapUPI fixtures. This command never targets a deployed API. */
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const result = spawnSync(process.execPath, [
  require.resolve('jest/bin/jest'), '--runInBand', 'tests/zapupi.readiness.jest.js',
], {
  cwd: path.join(__dirname, '..'),
  stdio: 'inherit',
});
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
