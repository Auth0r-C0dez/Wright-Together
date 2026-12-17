const $ = id => document.getElementById(id)
const recent = () => JSON.parse(localStorage.soloRecent || '[]')
  .filter(item => /^\/d\/[\da-f-]{36}$/.test(item.path))
let selected, trigger

function hideMenu() {
  $('fileMenu').hidden = true
  trigger?.setAttribute('aria-expanded', 'false')
}

function showMenu(button, item) {
  const menu = $('fileMenu')
  const close = trigger === button && !menu.hidden
  hideMenu()
  if (close) return
  selected = item
  trigger = button
  button.setAttribute('aria-expanded', 'true')
  menu.hidden = false
  const box = button.getBoundingClientRect()
  menu.style.left = Math.max(8, Math.min(box.left + 4, innerWidth - menu.offsetWidth - 8)) + 'px'
  menu.style.top = (box.bottom + menu.offsetHeight + 8 < innerHeight
    ? box.bottom + 3 : Math.max(8, box.top - menu.offsetHeight - 3)) + 'px'
  $('renameFile').focus()
}

function draw(items = recent()) {
  hideMenu()
  $('recent').replaceChildren(...items.map(item => {
    const row = document.createElement('div')
    row.className = 'fileRow'
    const button = document.createElement('button')
    button.className = 'dots'
    button.textContent = '•••'
    button.setAttribute('aria-label', 'Options for ' + item.title)
    button.setAttribute('aria-expanded', 'false')
    button.setAttribute('aria-controls', 'fileMenu')
    button.onclick = () => showMenu(button, item)
    const link = document.createElement('a')
    link.href = item.path
    link.title = link.textContent = item.title
    if (item.path === location.pathname) link.setAttribute('aria-current', 'page')
    row.append(button, link)
    return row
  }))
}

function store(items) {
  localStorage.soloRecent = JSON.stringify(items)
  draw(items)
}

export function remember(title) {
  const others = recent().filter(item => item.path !== location.pathname)
  store([{ path: location.pathname, title }, ...others.slice(0, 19)])
}

export function forget(path) {
  store(recent().filter(item => item.path !== path))
  if (path === location.pathname) location.replace('/library')
}

function ask(item, deleting) {
  hideMenu()
  const dialog = $('fileDialog')
  const input = $('newName')
  const confirm = $('confirmAction')
  const cancel = $('cancelAction')
  $('actionTitle').textContent = deleting ? 'Do you want to delete this file?' : 'Rename file'
  $('actionDetails').textContent = deleting
    ? '“' + item.title + '” will be permanently deleted for everyone. This cannot be undone.'
    : 'Enter a new name. The file type will stay the same.'
  input.disabled = input.hidden = deleting
  input.value = item.title.replace(/\.(txt|md|markdown)$/i, '')
  cancel.textContent = deleting ? 'No, keep file' : 'Cancel'
  cancel.onclick = () => dialog.close()
  confirm.textContent = deleting ? 'Yes, delete file' : 'Rename'
  confirm.classList.toggle('danger', deleting)
  $('actionError').textContent = ''
  $('fileForm').onsubmit = async event => {
    event.preventDefault()
    if (confirm.disabled) return
    confirm.disabled = cancel.disabled = true
    try {
      const response = await fetch(item.path, deleting
        ? { method: 'DELETE' } : { method: 'PUT', body: input.value.trim() })
      if (response.status === 410 || (deleting && response.ok)) {
        dialog.close()
        forget(item.path)
        return
      }
      if (!response.ok) {
        $('actionError').textContent = response.status === 400 ? 'Enter a valid file name.' : 'Use the browser that owns this file.'
        return
      }
      const title = await response.text()
      store(recent().map(entry => entry.path === item.path ? { ...entry, title } : entry))
      dialog.close()
    } catch {
      $('actionError').textContent = 'Could not reach the server. Please try again.'
    } finally {
      confirm.disabled = cancel.disabled = false
    }
  }
  dialog.showModal()
  if (deleting) cancel.focus()
  else input.select()
}

export function setupSidebar() {
  draw()
  $('renameFile').onclick = () => ask(selected, false)
  $('deleteFile').onclick = () => ask(selected, true)
  $('delete').onclick = () => ask({ path: location.pathname, title: $('title').textContent }, true)
  document.addEventListener('click', event => {
    if (!event.target.closest('#fileMenu, .dots')) hideMenu()
  })
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !$('fileMenu').hidden) {
      hideMenu()
      trigger?.focus()
    }
  })
  $('recent').onscroll = hideMenu
  window.addEventListener('resize', hideMenu)
  window.addEventListener('storage', event => {
    if (event.key === 'soloRecent') draw()
  })
}
