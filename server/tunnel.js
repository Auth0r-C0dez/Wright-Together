import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createInterface } from 'node:readline'

export function registeredOrigin(line) {
  try {
    const event = JSON.parse(line)
    const address = event.data?.address
    if (event.type === 'run.localhost.tunnel.registered' &&
        /^[a-z0-9-]+(?:\.app)?\.lhr\.life$/i.test(address)) return 'https://' + address
  } catch {
    // Banners and progress notices are not tunnel registrations.
  }
}

let child
let ready
let origin

export function stopTunnel() {
  child?.kill()
  child = ready = origin = undefined
}
process.once('exit', stopTunnel)

// One anonymous SSH connection serves only the separate guest listener.
export function startTunnel(port) {
  if (origin) return Promise.resolve(origin)
  if (ready) return ready
  mkdirSync('.tools', { recursive: true })
  const session = spawn('ssh', [
    '-F', 'none', '-T', '-o', 'BatchMode=yes', '-o', 'PubkeyAuthentication=no',
    '-o', 'UserKnownHostsFile=.tools/known_hosts', '-o', 'StrictHostKeyChecking=accept-new',
    '-o', 'ExitOnForwardFailure=yes', '-o', 'ConnectTimeout=12',
    '-o', 'ServerAliveInterval=25', '-o', 'ServerAliveCountMax=3',
    '-R', '80:127.0.0.1:' + port, 'nokey@localhost.run', '--', '--output', 'json'
  ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  child = session
  ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('Relay connection timed out'))
      session.kill()
    }, 25000)
    let diagnostic = ''
    session.stderr.on('data', data => { diagnostic = data.toString().trim().slice(-250) })
    createInterface({ input: session.stdout }).on('line', line => {
      const url = registeredOrigin(line)
      if (!url || child !== session) return
      clearTimeout(timeout)
      if (origin && origin !== url) console.log('Internet address changed. Copy a new link from Share.')
      origin = url
      resolve(url)
    })
    session.once('error', reject)
    session.once('close', () => {
      clearTimeout(timeout)
      if (child === session) {
        if (origin) console.log('Internet connection closed. Use Share for a fresh link.')
        child = ready = origin = undefined
      }
      reject(new Error(diagnostic || 'Relay disconnected'))
    })
  })
  return ready
}
