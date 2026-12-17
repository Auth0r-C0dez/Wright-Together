import { createServer } from 'node:http'
import { gzipSync } from 'node:zlib'
import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { shareOptions, listen, lookup, isShared, publish, revoke, isLocal } from './sharing.js'
import { WebSocketServer } from 'ws'
import { docs, setupWSConnection, setPersistence } from '@y/websocket-server/utils'
import { Doc, applyUpdate, encodeStateAsUpdate } from 'yjs'
import { textFiles } from './text-files.js'
import { exportPdf } from './pdf.js'

const folder = process.env.DATA_DIR || 'data'
mkdirSync(folder, { recursive: true })
const ownerFile = id => join(folder, id + '.owner')
const exists = id => existsSync(ownerFile(id)) || existsSync(join(folder, id + '.yjs'))
const ownerKey = req => req.headers.cookie?.match(/(?:^|;\s*)soloOwner=([a-f0-9-]{36})(?:;|$)/)?.[1]
const digest = key => createHash('sha256').update(key).digest('hex')

function owns(req, id) {
  return Boolean(ownerKey(req)) && existsSync(ownerFile(id)) &&
    readFileSync(ownerFile(id), 'utf8') === digest(ownerKey(req))
}

function assignOwner(req, res, id) {
  const key = ownerKey(req) || randomUUID()
  writeFileSync(ownerFile(id), digest(key), { flag: 'wx' })
  res.setHeader('Set-Cookie', 'soloOwner=' + key + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000')
}

function sameOrigin(req) {
  const origin = req.headers.origin
  return origin === 'http://' + req.headers.host || origin === 'https://' + req.headers.host
}

// Load before the first sync handshake. Coalesce bursts of typing into one snapshot.
const pending = new Map()
const copies = textFiles(folder, loadSnapshot)
function save(id, doc) {
  clearTimeout(pending.get(id))
  const file = join(folder, id + '.yjs')
  writeFileSync(file + '.tmp', encodeStateAsUpdate(doc))
  renameSync(file + '.tmp', file)
  pending.delete(id)
  try {
    copies.write(id, doc)
  } catch (error) {
    console.error('Could not update text copy:', error.message)
  }
}

function loadSnapshot(id, doc) {
  try {
    applyUpdate(doc, readFileSync(join(folder, id + '.yjs')))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

setPersistence({
  bindState(id, doc) {
    loadSnapshot(id, doc)
    doc.on('update', () => {
      if (!doc.deleted && !pending.has(id)) pending.set(id, setTimeout(() => save(id, doc), 500))
    })
  },
  async writeState(id, doc) {
    if (pending.has(id)) save(id, doc)
  }
})

const assets = new Map([
  ['/wt.svg', ['image/svg+xml', readFileSync('client/wt.svg')]],
  ['/guest.js', ['text/javascript', readFileSync('dist/guest.js')]],
  ['/editor.js', ['text/javascript', readFileSync('dist/editor.js')]],
  ['/style.css', ['text/css', readFileSync('client/style.css')]]
])
const page = readFileSync('client/index.html')
// The free relay can be slow. Guests fetch the pinned libraries directly, while
// the host and clients without CDN access use the full local bundle.
const imports = {}
for (const name of ['@codemirror/state', '@codemirror/view', '@codemirror/commands', 'markdown-it', 'yjs', 'y-websocket', 'y-codemirror.next']) {
  const { version } = JSON.parse(readFileSync('node_modules/' + name + '/package.json'))
  const peers = ['@codemirror/state', '@codemirror/view', 'yjs'].filter(peer => peer !== name)
  imports[name] = 'https://esm.sh/' + name + '@' + version + '?bundle&external=' + peers.join(',')
}
const guestPage = page.toString().replace('<script defer src="/editor.js"></script>', `
  <meta name="referrer" content="no-referrer">
  <script type="importmap">${JSON.stringify({ imports })}</script>
  <script type="module">
    import('/guest.js').catch(() => {
      document.getElementById('status').textContent = 'Loading full editor…'
      import('/editor.js')
    })
  </script>`)
const compressed = new Map([...assets].map(([path, [, body]]) => [path, gzipSync(body)]))
const room = /^\/d\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/
const invitation = /^\/s\/([0-9a-f]{64})$/

function disconnectGuests(id) {
  revoke(id)
  for (const ws of docs.get(id)?.conns.keys() || []) {
    if (!ws.guest) continue
    // Reject any edits already in flight during the closing handshake.
    ws.removeAllListeners('message')
    ws.close(4003, 'Sharing stopped')
  }
}

async function renameDocument(req, res, id) {
  try {
    let body = ''
    req.setEncoding('utf8')
    for await (const part of req) {
      body += part
      if (body.length > 1024) return res.writeHead(413).end()
    }
    const name = body.trim().replace(/\.(txt|md|markdown)$/i, '').trim()
    if (!name || name.length > 100 || /^[.]+$|[<>:"/\\|?*\x00-\x1f]/.test(name)) {
      return res.writeHead(400).end('Enter a valid file name.')
    }
    if (!exists(id)) return res.writeHead(410).end()
    // Use the live Y.Map when connected, or update the saved document in place.
    const live = docs.get(id)
    const doc = live || new Doc()
    if (!live) loadSnapshot(id, doc)
    const settings = doc.getMap('settings')
    settings.set('name', name)
    save(id, doc)
    const title = name + (settings.get('format') === 'md' ? '.md' : '.txt')
    if (!live) doc.destroy()
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.end(title)
  } catch (error) {
    console.error('Rename failed', error.message)
    res.writeHead(500).end()
  }
}

function handleRequest(req, res, remote) {
  res.setHeader('Cache-Control', 'no-store')
  const token = invitation.exec(req.url)?.[1]
  const id = token ? lookup(token, remote) : room.exec(req.url)?.[1]
  if (remote || token) {
    if (!assets.has(req.url) && (!token || !id)) return res.writeHead(404).end('This link is inactive. Ask the owner for a new link.')
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(403).end()
    if (id && req.headers.accept === 'application/json') {
      res.setHeader('Content-Type', 'application/json')
      return res.end(JSON.stringify({ guest: true, canDelete: false }))
    }
  }
  if (req.url === '/') {
    if (req.method === 'HEAD') return res.writeHead(200).end()
    if (!['GET', 'POST'].includes(req.method)) return res.writeHead(405).end()
    const id = randomUUID()
    assignOwner(req, res, id)
    copies.write(id)
    if (req.method === 'POST') return res.end('/d/' + id)
    res.writeHead(303, { Location: '/d/' + id })
    return res.end()
  }
  if (id && !exists(id)) {
    return res.writeHead(410, { 'Content-Type': 'text/html; charset=utf-8' })
      .end('<h1>Document unavailable</h1><p>This link is no longer active.</p><a href="/library">Back to documents</a>' +
        '<script>localStorage.soloRecent=JSON.stringify(JSON.parse(localStorage.soloRecent||"[]").filter(item=>item.path!==location.pathname))</script>')
  }
  if (id && !token) {
    // Assign pre-ownership snapshots once, only via the local editor.
    if (!existsSync(ownerFile(id)) && req.method === 'GET' && isLocal(req) && !req.headers['cf-ray']) {
      assignOwner(req, res, id)
    } else if (!owns(req, id)) {
      return res.writeHead(403).end('Private document. Ask the owner for a share link.')
    }
  }
  if (id && req.method === 'GET' && req.headers.accept === 'application/pdf') {
    return exportPdf(res, docs.get(id), () => exists(id) &&
      (token ? lookup(token, remote) === id : owns(req, id)))
  }
  if (id && req.method === 'PUT') {
    if (!sameOrigin(req)) return res.writeHead(403).end()
    return renameDocument(req, res, id)
  }
  if (id && ['POST', 'PATCH'].includes(req.method)) {
    if (!sameOrigin(req)) return res.writeHead(403).end()
    if (req.method === 'PATCH') {
      disconnectGuests(id)
      return res.writeHead(204).end()
    }
    const relay = req.headers['x-solo-relay'] === 'yes'
    if (relay && !shareOptions(req).tunnel) return res.writeHead(403).end()
    res.setHeader('Content-Type', 'application/json')
    return publish(id, guest, relay).then(link => res.end(JSON.stringify(link))).catch(error => {
      console.error('Internet sharing failed:', error.message)
      res.writeHead(503).end('Relay unavailable')
    })
  }
  if (id && req.method === 'DELETE') {
    if (!sameOrigin(req)) return res.writeHead(403).end()
    const doc = docs.get(id)
    if (doc) doc.deleted = true
    clearTimeout(pending.get(id))
    pending.delete(id)
    copies.remove(id)
    for (const ext of ['.yjs.tmp', '.yjs', '.owner']) rmSync(join(folder, id + ext), { force: true })
    for (const ws of doc?.conns.keys() || []) ws.close(4004, 'Document deleted')
    revoke(id)
    return res.writeHead(204).end()
  }
  if (id && req.headers.accept === 'application/json') {
    res.setHeader('Content-Type', 'application/json')
    return res.end(JSON.stringify({ canDelete: true, sharing: isShared(id), ...shareOptions(req) }))
  }
  const asset = id || req.url === '/library' ? ['text/html', remote ? guestPage : page] : assets.get(req.url)
  if (!asset) return res.writeHead(404).end('Not found')
  const gzip = compressed.has(req.url) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')
  if (gzip) res.setHeader('Content-Encoding', 'gzip')
  res.setHeader('Vary', 'Accept, Accept-Encoding')
  res.writeHead(200, {
    'Content-Type': asset[0] + '; charset=utf-8',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': id ? 'no-store' : 'no-cache'
  })
  res.end(gzip ? compressed.get(req.url) : asset[1])
}

const server = createServer((req, res) => handleRequest(req, res, false))
const guest = createServer((req, res) => handleRequest(req, res, true))

const sockets = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 })
function upgrade(req, socket, head, remote) {
  const match = room.exec(req.url)
  const token = invitation.exec(req.url)?.[1]
  const origin = req.headers.origin
  if ((!match && !token) || (origin && !sameOrigin(req))) {
    return socket.destroy()
  }
  sockets.handleUpgrade(req, socket, head, ws => {
    const id = token ? lookup(token, remote) : match[1]
    if (!id || (remote && !token)) return ws.close(4003, 'Sharing stopped')
    if (!exists(id)) return ws.close(4004, 'Document unavailable')
    if (!token && !owns(req, id)) return ws.close(4003, 'Private document')
    ws.guest = Boolean(token)
    setupWSConnection(ws, req, { docName: id })
  })
}
server.on('upgrade', (req, socket, head) => upgrade(req, socket, head, false))
guest.on('upgrade', (req, socket, head) => upgrade(req, socket, head, true))

listen(server, guest)
