const assert = require('node:assert/strict')
const { spawn, spawnSync } = require('node:child_process')
const { once } = require('node:events')
const { join } = require('node:path')
const test = require('node:test')

const { npmCommand } = require('../helpers/npm-command.cjs')

const repoRoot = join(__dirname, '..', '..')

test('compiled server reaches the listening state with minimal environment', async () => {
  const npm = npmCommand(['run', 'build:server'])
  const build = spawnSync(npm.command, npm.args, {
    cwd: repoRoot,
    encoding: 'utf8',
    shell: npm.shell,
  })
  assert.equal(build.status, 0, `${build.stdout}\n${build.stderr}`)

  const child = spawn(process.execPath, ['build/server.js'], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: '0',
      PK: `0x${'1'.repeat(64)}`,
      TURNSTILE_SECRET: 'test-secret',
      TURNSTILE_ACTION: 'faucet-drip',
      TURNSTILE_HOSTNAMES: 'faucet.doschain.com',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  let output = ''
  try {
    await new Promise((resolve, reject) => {
      const finish = (callback) => {
        clearTimeout(timeout)
        child.stdout.off('data', onData)
        child.stderr.off('data', onData)
        child.off('exit', onExit)
        callback()
      }
      const onData = (chunk) => {
        output += chunk
        if (output.includes('Server started at port 0')) {
          finish(resolve)
        }
      }
      const onExit = (code) => finish(() => reject(new Error(`Server exited with code ${code}:\n${output}`)))
      const timeout = setTimeout(
        () => finish(() => reject(new Error(`Server startup timed out:\n${output}`))),
        10_000,
      )

      child.stdout.on('data', onData)
      child.stderr.on('data', onData)
      child.once('exit', onExit)
    })
  } finally {
    if (child.exitCode === null) {
      const exited = once(child, 'exit')
      child.kill()
      await exited
    }
  }
})
