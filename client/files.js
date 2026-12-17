import { readable, renderDocument, safeStem, titleOf } from '../shared/content.js'

const $ = id => document.getElementById(id)
const defaults = { font: 'serif', style: 'normal', size: '18', color: '#242827' }
const fonts = { serif: 'Georgia, serif', sans: 'system-ui, sans-serif', mono: 'Consolas, monospace' }

export function setupFiles(doc, text, view, refresh) {
  const settings = doc.getMap('settings')
  const pending = sessionStorage.getItem(location.pathname)
  if (pending) {
    const file = JSON.parse(pending)
    doc.transact(() => {
      settings.set('name', file.name)
      settings.set('format', file.format)
      text.insert(0, file.body)
    }, 'import')
    sessionStorage.removeItem(location.pathname)
  }

  function render() {
    refresh()
    const isMarkdown = settings.get('format') === 'md'
    $('format').value = isMarkdown ? 'md' : 'txt'
    $('previewButton').hidden = !isMarkdown
    if (!isMarkdown) $('previewPane').hidden = true
    const split = !$('previewPane').hidden
    $('workspace').classList.toggle('split', split)
    $('previewButton').setAttribute('aria-pressed', String(split))
    $('previewButton').textContent = split ? 'Hide preview' : 'Preview'
    if (split) {
      const offset = $('preview').scrollTop
      $('preview').innerHTML = renderDocument(text.toString(), true)
      $('preview').scrollTop = offset
    }
    $('filename').textContent = safeStem(titleOf(text.toString(), settings)) + '.' + $('format').value
  }

  function appearance() {
    for (const [key, fallback] of Object.entries(defaults)) {
      const value = settings.get(key)
      const valid = typeof value === 'string' && (key === 'color'
        ? /^#[0-9a-f]{6}$/i.test(value)
        : Array.from($(key).options).some(option => option.value === value))
      $(key).value = valid ? value : fallback
    }
    const css = document.documentElement.style
    css.setProperty('--font', fonts[$('font').value])
    css.setProperty('--size', $('size').value + 'px')
    css.setProperty('--ink', $('color').value)
    css.setProperty('--weight', ['bold', 'both'].includes($('style').value) ? '700' : '400')
    css.setProperty('--slant', ['italic', 'both'].includes($('style').value) ? 'italic' : 'normal')
    view.requestMeasure()
    render()
  }
  for (const key of [...Object.keys(defaults), 'format']) {
    $(key).onchange = () => settings.set(key, $(key).value)
  }
  $('appearance').onclick = () => $('styles').showModal()
  $('reset').onclick = () => doc.transact(() => {
    for (const key of Object.keys(defaults)) settings.delete(key)
  })
  $('previewButton').onclick = () => {
    $('previewPane').hidden = !$('previewPane').hidden
    render()
    view.requestMeasure()
  }
  $('download').onclick = () => {
    $('exportStatus').textContent = ''
    $('downloads').showModal()
  }
  for (const button of document.querySelectorAll('[data-export]')) {
    button.onclick = async () => {
      const format = button.dataset.export
      const stem = safeStem(titleOf(text.toString(), settings))
      button.disabled = true
      try {
        let blob
        if (format === 'pdf') {
          if (!$('status').classList.contains('online')) throw new Error('Reconnect before exporting PDF.')
          $('exportStatus').textContent = 'Preparing PDF…'
          const response = await fetch(location.pathname, { headers: { Accept: 'application/pdf' } })
          if (!response.ok || response.headers.get('content-type') !== 'application/pdf') {
            throw new Error(response.status === 500 ? await response.text() : 'PDF unavailable. Please retry.')
          }
          blob = await response.blob()
        } else {
          blob = format === 'md' ? new Blob([text.toString()], { type: 'text/markdown' }) :
            new Blob([readable(text.toString())], { type: 'text/plain' })
        }
        const link = document.createElement('a')
        link.href = URL.createObjectURL(blob)
        link.download = stem + '.' + format
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 1000)
        $('downloads').close()
      } catch (error) {
        $('exportStatus').textContent = error.message
      } finally {
        button.disabled = false
      }
    }
  }
  settings.observe(appearance)
  text.observe(render)
  appearance()
}

export function setupImport() {
  $('open').onclick = () => $('file').click()
  $('file').onchange = async () => {
    const file = $('file').files[0]
    $('file').value = ''
    if (!file) return
    if (!/^(readme|.+\.(md|markdown|txt))$/i.test(file.name) || file.size > 5 * 1024 * 1024) {
      return alert('Choose a README, Markdown or .txt file up to 5 MiB.')
    }
    try {
      const body = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      const response = await fetch('/', { method: 'POST' })
      if (!response.ok) throw new Error('Cannot create document')
      const path = await response.text()
      if (!/^\/d\/[a-f0-9-]{36}$/.test(path)) throw new Error('Invalid path')
      sessionStorage.setItem(path, JSON.stringify({
        name: file.name.replace(/\.(txt|md|markdown)$/i, ''),
        format: /\.txt$/i.test(file.name) ? 'txt' : 'md',
        body: body.replace(/\r\n?/g, '\n')
      }))
      location.assign(path)
    } catch {
      alert('Could not import this file. Check UTF-8 encoding, browser storage and your connection.')
    }
  }
}
