const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const { npmCommand } = require('../helpers/npm-command.cjs');

test('client build runs through npm and emits the configured production bundle', () => {
  const npm = npmCommand(['run', 'build', '--prefix', 'client']);
  const result = spawnSync(
    npm.command,
    npm.args,
    {
      cwd: join(__dirname, '..', '..'),
      encoding: 'utf8',
      env: { ...process.env, BUILD_PATH: undefined },
      shell: npm.shell,
    },
  );

  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.equal(existsSync(join(__dirname, '..', '..', 'build', 'client', 'index.html')), true);
});
