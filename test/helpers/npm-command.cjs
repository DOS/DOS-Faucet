const { dirname, join } = require('node:path')

function npmCommand(args) {
  if (process.env.npm_execpath) {
    return {
      command: process.execPath,
      args: [process.env.npm_execpath, ...args],
      shell: false,
    }
  }

  if (process.platform === 'win32') {
    return {
      command: 'pwsh.exe',
      args: ['-NoProfile', '-Command', 'npm', ...args],
      shell: false,
    }
  }

  return { command: 'npm', args, shell: false }
}

module.exports = { npmCommand }
