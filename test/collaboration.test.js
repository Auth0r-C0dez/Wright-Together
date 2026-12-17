import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises'
import { readable, renderDocument, safeStem } from '../shared/content.js'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Doc } from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import WebSocket from 'ws'
import { registeredOrigin } from '../server/tunnel.js'

test('relay parser accepts registrations only, ignoring banners and unrelated addresses', () => {
  const data = { address: 'test123.app.lhr.life' }
  const type = 'run.localhost.tunnel.registered'
  assert.equal(registeredOrigin(JSON.stringify({ type, data })), 'https://' + data.address)
  assert.equal(registeredOrigin('Welcome to localhost.run'), undefined)
  assert.equal(registeredOrigin(JSON.stringify({ type: 'notice', data })), undefined)
  assert.equal(registeredOrigin(JSON.stringify({ type, data: { address: 'example.org' } })), undefined)
})

async function until(check) {
  for (let i = 0; i < 200; i++) {
    if (check()) return
    await delay(25)
  }
  assert.fail('Timed out waiting for ' + check)
}

test('image source renders safely and plain text stays readable', () => {
  const source = '![photo](data:image/png;base64,AAAA)'
  assert.equal(readable(source), '[Image: photo]')
  assert.match(renderDocument(source, true), /<img alt="photo" src="data:image\/png;base64,AAAA">/)
  assert.match(renderDocument(source, false), /<img /)
  assert.doesNotMatch(renderDocument('![remote](https://example.org/img.png)', true), /<img/)
  assert.equal(safeStem('CON'), '_CON')
  assert.equal(safeStem('Draft: first/second'), 'Draft_ first_second')
})

test('independent WebSocket clients merge, reconnect and recover after restart', { timeout: 30000 }, async t => {
  const folder = await mkdtemp(join(tmpdir(), 'solo-test-'))
  let child, base
  const clients = []
  async function start() {
    child = spawn(process.execPath, ['server/index.js'], {
      env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DATA_DIR: folder, PUBLIC_URL: 'https://solo.example.com' },
      stdio: ['ignore', 'pipe', 'inherit']
    })
    const [output] = await once(child.stdout, 'data')
    base = output.toString().trim().split(' ').pop()
  }
  async function stop() {
    for (const { provider, doc } of clients.splice(0)) {
      provider.destroy()
      doc.destroy()
    }
    if (child?.pid && child.exitCode === null) {
      const exit = once(child, 'exit')
      child.kill()
      await exit
    }
  }
  t.after(async () => {
    await stop()
    await rm(folder, { recursive: true, force: true })
  })
  async function connect(path, ownerCookie) {
    const doc = new Doc()
    class OwnerSocket extends WebSocket {
      constructor(url) { super(url, { headers: { cookie: ownerCookie } }) }
    }
    const provider = new WebsocketProvider(base.replace('http:', 'ws:'), path.slice(1), doc,
      { WebSocketPolyfill: ownerCookie ? OwnerSocket : WebSocket, disableBc: true })
    clients.push({ doc, provider })
    provider.awareness.setLocalStateField('user', { name: 'Guest ' + doc.clientID })
    await until(() => provider.synced)
    return { provider, text: doc.getText('body'), settings: doc.getMap('settings') }
  }
  await start()
  const creation = await fetch(base, { redirect: 'manual' })
  const room = creation.headers.get('location')
  const cookie = creation.headers.get('set-cookie').split(';')[0]
  assert.equal((await fetch(base + room, { method: 'POST', headers: { Origin: base } })).status, 403)
  assert.equal((await fetch(base + room, { method: 'PATCH', headers: { Origin: base } })).status, 403)
  const options = await fetch(base + room, { headers: { Accept: 'application/json', cookie } })
  assert.deepEqual(await options.json(), { internet: 'https://solo.example.com', canDelete: true, lan: [], sharing: false })
  const admin = (path, method) => fetch(base + path, { method, headers: { Origin: base, cookie } })
  const share = async path => (await (await admin(path, 'POST')).json()).path
  const denied = async path => {
    const ws = new WebSocket(base.replace('http:', 'ws:') + path)
    let messages = 0
    ws.on('message', () => messages++)
    assert.equal((await once(ws, 'close'))[0], 4003)
    assert.equal(messages, 0)
  }
  assert.equal((await fetch(base + room)).status, 403)
  await denied(room)
  const otherRoom = (await fetch(base, { redirect: 'manual', headers: { cookie } })).headers.get('location')
  const copies = join(folder, 'text-files')
  const files = async () => (await readdir(copies)).sort()
  assert.deepEqual(await files(), ['Untitled (2).txt', 'Untitled.txt'])
  const rename = (path, body, key = cookie) => fetch(base + path, {
    method: 'PUT', body, headers: { Origin: base, cookie: key }
  })
  assert.equal((await rename(room, 'Denied', '')).status, 403)
  assert.equal((await rename(room, 'bad/name')).status, 400)
  assert.equal(await (await rename(otherRoom, 'Archive')).text(), 'Archive.txt')
  assert.deepEqual(await files(), ['Archive.txt', 'Untitled.txt'])
  const firstLink = await share(room)
  const otherLink = await share(otherRoom)
  assert.match(firstLink, /^\/s\/[a-f0-9]{64}$/)
  assert.notEqual(firstLink, otherLink)
  assert.equal(await share(room), firstLink)
  assert.equal((await admin(firstLink, 'DELETE')).status, 403)
  assert.equal((await admin(firstLink, 'PATCH')).status, 403)
  const a = await connect(room, cookie)
  const b = await connect(firstLink)
  const isolated = await connect(otherLink)
  assert.equal(isolated.settings.get('name'), 'Archive')
  assert.equal((await rename(firstLink, 'Denied')).status, 403)
  a.settings.set('format', 'md')
  await until(() => b.settings.get('format') === 'md')
  assert.equal(await (await rename(room, 'Project notes.md')).text(), 'Project notes.md')
  await until(() => b.settings.get('name') === 'Project notes')
  await until(() => a.provider.awareness.getStates().size === 2)

  // Both inserts reference the same position before either client can receive the other.
  a.text.insert(0, 'A')
  b.text.insert(0, 'B')
  await until(() => a.text.length === 2 && b.text.length === 2)
  assert.equal(a.text.toString(), b.text.toString())
  assert.equal([...a.text.toString()].sort().join(''), 'AB')

  b.provider.disconnect()
  await until(() => a.provider.awareness.getStates().size === 1)
  b.text.insert(2, ' offline')
  a.text.delete(0, 1)
  a.text.insert(1, ' online')
  b.provider.connect()
  await until(() => b.provider.synced && a.text.toString() === b.text.toString())
  const merged = a.text.toString()
  assert.match(merged, /^[AB]( offline online| online offline)$/)
  assert.equal(isolated.text.length, 0)

  const guestClosed = new Promise(resolve => b.provider.on('connection-close', event => {
    b.provider.shouldConnect = false
    resolve(event?.code)
  }))
  assert.equal((await admin(room, 'PATCH')).status, 204)
  assert.equal(await guestClosed, 4003)
  assert.equal(a.provider.synced, true)
  assert.equal(isolated.provider.synced, true)
  assert.equal((await fetch(base + firstLink)).status, 404)
  await denied(firstLink)
  const replacement = await share(room)
  assert.notEqual(replacement, firstLink)
  await denied(firstLink)
  assert.equal((await fetch(base + firstLink)).status, 404)
  assert.equal((await fetch(base + otherLink)).status, 200)
  const rejoined = await connect(replacement)
  assert.equal(rejoined.text.toString(), merged)

  await delay(750) // allow the server's batched snapshot to reach disk
  assert.equal(await readFile(join(copies, 'Project notes.txt'), 'utf8'), merged)
  await stop()
  await start()
  await denied(replacement)
  const restored = await connect(room, cookie)
  assert.equal(restored.settings.get('name'), 'Project notes')
  assert.equal(restored.text.toString(), merged)
  const other = await connect(await share(room))
  const remove = headers => fetch(base + room, { method: 'DELETE', headers })
  assert.equal((await remove({ Origin: base })).status, 403)
  assert.equal((await remove({ Origin: 'https://other.example', cookie })).status, 403)
  const closes = [restored, other].map(({ provider }) => new Promise(resolve => {
    provider.on('connection-close', event => {
      if (event) {
        provider.shouldConnect = false
        resolve(event.code)
      }
    })
  }))
  restored.text.insert(0, 'pending write')
  await until(() => other.text.toString().startsWith('pending'))
  assert.equal((await remove({ Origin: base, cookie })).status, 204)
  assert.deepEqual(await Promise.all(closes), [4004, 4004])
  await delay(600)
  assert.deepEqual(await files(), ['Archive.txt'])
  assert.equal((await fetch(base + room)).status, 410)
  const stale = new WebSocket(base.replace('http:', 'ws:') + room)
  assert.equal((await once(stale, 'close'))[0], 4004)
  await stop()
  await start()
  assert.equal((await fetch(base + room)).status, 410)
})
