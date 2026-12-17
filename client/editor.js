import { EditorView, keymap, Decoration, placeholder } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next'
import { WebsocketProvider } from 'y-websocket'
import { Doc, UndoManager } from 'yjs'
import { setupFiles } from './files.js'
import { setupSharing } from './sharing.js'
import { remember, forget } from './sidebar.js'
import { clipboard } from './clipboard.js'
import { readable, titleOf } from '../shared/content.js'

const $ = id => document.getElementById(id)
const doc = new Doc()
const text = doc.getText('body')
const history = new UndoManager(text)
const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
const guest = location.pathname.startsWith('/s/')
const provider = new WebsocketProvider(protocol + '//' + location.host + location.pathname.slice(0, 2),
  location.pathname.slice(3), doc, { disableBc: true })
const awareness = provider.awareness
let removed = false

const view = new EditorView({
  parent: $('editor'),
  extensions: [
    EditorView.contentAttributes.of({ 'aria-label': 'Document text', spellcheck: 'true' }),
    EditorView.lineWrapping,
    EditorView.decorations.of(Decoration.set([Decoration.line({ class: 'heading' }).range(0)])),
    placeholder('Untitled'),
    clipboard(text),
    keymap.of([...yUndoManagerKeymap, ...defaultKeymap]),
    yCollab(text, awareness, { undoManager: history })
  ]
})

function updateHistory() {
  $('undo').disabled = !history.canUndo()
  $('redo').disabled = !history.canRedo()
}
for (const event of ['stack-item-added', 'stack-item-popped', 'stack-cleared']) {
  history.on(event, updateHistory)
}
updateHistory()
for (const action of ['undo', 'redo']) {
  $(action).onclick = () => {
    history[action]()
    view.focus()
  }
}

function status() {
  if (removed) return
  if (guest) document.body.classList.toggle('locked', !provider.synced)
  $('status').textContent = provider.synced ? 'Connected' :
    provider.wsconnected ? 'Syncing…' : 'Reconnecting…'
  $('status').classList.toggle('online', provider.synced)
}
provider.on('sync', status)
provider.on('status', status)
if (guest) {
  status()
  $('share').hidden = true
  window.addEventListener('pagehide', () => document.body.classList.add('locked'))
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload()
  })
}

const colors = ['#236b60', '#7751ab', '#bd532d', '#3462ae', '#b23c66']
const color = colors[doc.clientID % colors.length]
function identify(name) {
  $('name').textContent = name
  $('profile').firstElementChild.textContent = initials(name)
  $('profile').firstElementChild.style.background = color
  awareness.setLocalStateField('user', { name, color, colorLight: color + '30' })
}
function initials(name) {
  return name.startsWith('Guest ') ? name.slice(-2) : Array.from(name)[0].toUpperCase()
}
function showPeople() {
  const users = [...awareness.getStates().values()].map(state => state.user)
    .filter(user => typeof user?.name === 'string' && user.name)
  $('people').replaceChildren(...users.slice(0, 4).map(user => {
    const avatar = document.createElement('span')
    avatar.className = 'avatar'
    avatar.style.backgroundColor = user.color
    avatar.title = user.name
    avatar.textContent = initials(user.name)
    return avatar
  }))
  if (users.length > 4) $('people').append(' +' + (users.length - 4))
}
awareness.on('change', showPeople)
identify(localStorage.soloName || 'Guest ' + (doc.clientID % 1000))
$('profile').onclick = () => {
  const name = prompt('Your display name', $('name').textContent)?.trim().slice(0, 32)
  if (name) {
    localStorage.soloName = name
    identify(name)
  }
}

let lastTitle
function refresh() {
  const value = readable(text.toString())
  const words = value.match(/\S+/gu)?.length || 0
  $('count').textContent = words + (words === 1 ? ' word' : ' words') + '   ·   ' +
    Array.from(value).length + ' characters'
  const settings = doc.getMap('settings')
  const title = titleOf(value, settings) + (settings.get('name') ? settings.get('format') === 'md' ? '.md' : '.txt' : '')
  if (lastTitle === title) return
  lastTitle = title
  document.title = title + ' — Wright Together'
  $('title').textContent = title
  if (!guest) remember(title)
}
setupFiles(doc, text, view, () => {
  refresh()
  return lastTitle
})

function deleted(stopped = false) {
  if (removed) return
  removed = true
  provider.disconnect()
  view.destroy()
  if (!guest) return forget(location.pathname)
  document.title = 'Wright Together'
  document.querySelector('main').remove()
  $('sidebar').remove()
  document.body.classList.remove('locked')
  document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close())
  if (stopped) {
    $('removed').querySelector('h1').textContent = 'Sharing stopped'
    $('removed').querySelector('p').textContent = 'Ask the host for a new link.'
  }
  $('removed').oncancel = event => event.preventDefault()
  $('removed').showModal()
}
provider.on('connection-close', event => {
  if (event?.code === 4004) queueMicrotask(deleted)
  if (event?.code === 4003) queueMicrotask(() => deleted(true))
})
setupSharing(deleted)
window.addEventListener('beforeunload', event => {
  if (!guest && !removed && !provider.synced && history.canUndo()) {
    event.preventDefault()
    event.returnValue = true
  }
})
