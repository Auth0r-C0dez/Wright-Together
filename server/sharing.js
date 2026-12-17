import { networkInterfaces } from 'node:os'
import { randomBytes } from 'node:crypto'
import { startTunnel, stopTunnel } from './tunnel.js'

const host = process.env.HOST || '0.0.0.0'
const publicOrigin = process.env.PUBLIC_URL ? new URL(process.env.PUBLIC_URL).origin : null
// Guest capabilities last only for this server session. The private document ID
// never appears in an invitation and cannot be used as an invitation.
const invitations = new Map()
const byToken = new Map()
let idleTimer

export function isLocal(req) {
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host) &&
    req.socket.remoteAddress === '127.0.0.1' && !req.headers['x-forwarded-for'] && !req.headers.forwarded
}

export function shareOptions(req) {
  const options = { internet: publicOrigin, lan: [] }
  if (isLocal(req) && !publicOrigin) options.tunnel = true
  if (isLocal(req) && host === '0.0.0.0') {
    const interfaces = Object.entries(networkInterfaces())
      .sort(([a], [b]) => Number(/virtual|vEthernet|docker|wsl/i.test(a)) - Number(/virtual|vEthernet|docker|wsl/i.test(b)))
    options.lan = interfaces.flatMap(([, addresses]) => addresses)
      .filter(ip => ip.family === 'IPv4' && !ip.internal &&
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip.address))
      .map(ip => 'http://' + ip.address + ':' + req.socket.localPort)
  }
  return options
}

export function lookup(token, remote) {
  const invite = byToken.get(token)
  if (!invite || (remote && !invite.internet)) return
  return invite.id
}

export function isShared(id) {
  return invitations.has(id)
}

export async function publish(id, guest, relay) {
  let invite = invitations.get(id)
  if (!invite) {
    invite = { id, token: randomBytes(32).toString('hex'), internet: false }
    invitations.set(id, invite)
  }
  let origin = null
  if (relay) {
    clearTimeout(idleTimer)
    origin = await startTunnel(guest.address().port)
    // A pending relay must not re-enable a stopped or deleted invitation.
    if (invitations.get(id) !== invite) throw new Error('Sharing stopped')
    invite.internet = true
  }
  byToken.set(invite.token, invite)
  return { path: '/s/' + invite.token, origin }
}

export function revoke(id) {
  // Let the relay deliver the close frame before tearing down its SSH session.
  const invite = invitations.get(id)
  if (!invite) return
  invitations.delete(id)
  byToken.delete(invite.token)
  if (!invitations.size) idleTimer = setTimeout(stopTunnel, 1500)
}

export function listen(server, guest) {
  guest.listen(0, '127.0.0.1', () => {
    server.listen(Number(process.env.PORT ?? 3000), host, () => {
      const port = server.address().port
      console.log('Open http://127.0.0.1:' + port)
    })
  })
}
