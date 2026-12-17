import { StateField } from '@codemirror/state'
import { Decoration, EditorView, WidgetType } from '@codemirror/view'
import { createAbsolutePositionFromRelativePosition, createRelativePositionFromTypeIndex } from 'yjs'
import { attachment } from '../shared/content.js'

class Attachment extends WidgetType {
  constructor(name, url) {
    super()
    this.name = name
    this.url = url
  }
  eq(other) {
    return this.url === other.url && this.name === other.name
  }
  toDOM(view) {
    const link = document.createElement('a')
    link.className = 'attachment'
    link.href = this.url
    link.download = this.name
    link.title = 'Download ' + this.name
    if (this.url.startsWith('data:image/')) {
      const image = document.createElement('img')
      image.alt = this.name
      image.onload = () => view.requestMeasure()
      image.src = this.url
      link.append(image)
    } else {
      link.textContent = '↓ ' + this.name
    }
    return link
  }
}

function widgets(state) {
  const ranges = []
  for (const match of state.doc.toString().matchAll(attachment)) {
    const widget = new Attachment(match[2], match[3])
    ranges.push(Decoration.replace({ widget }).range(match.index, match.index + match[0].length))
  }
  return Decoration.set(ranges)
}

const attachments = StateField.define({
  create: widgets,
  update: (value, transaction) => transaction.docChanged ? widgets(transaction.state) : value,
  provide: field => [
    EditorView.decorations.from(field),
    EditorView.atomicRanges.of(view => view.state.field(field))
  ]
})

async function fileMarkup(file) {
  if (/^text\/(plain|markdown|csv)/.test(file.type)) return file.text()
  const name = (file.name || 'clipboard').replace(/[\[\]\\\r\n]/g, '_').slice(0, 120)
  const image = /^image\/(png|jpeg|gif|webp)$/i.test(file.type)
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reject
    reader.onload = () => resolve(reader.result)
    reader.readAsDataURL(image ? file : file.slice(0, file.size, 'application/octet-stream'))
  })
  return (image ? '!' : '') + '[' + name + '](' + data + ')'
}

export function clipboard(text) {
  return [attachments, EditorView.domEventHandlers({
    paste(event, view) {
      const data = event.clipboardData
      if (!data) return false
      const files = Array.from(data.files)
      const plain = data.getData('text/plain')
      const html = data.getData('text/html')
      if (!files.length && plain && !/<img\b[^>]*\bsrc=["']data:image\//i.test(html)) return false
      let fallback = data.getData('text/uri-list')
      if (!files.length && html) {
        const template = document.createElement('template')
        template.innerHTML = html
        for (const element of template.content.querySelectorAll('script,style')) element.remove()
        for (const line of template.content.querySelectorAll('br,p,div,li,tr')) line.after('\n')
        for (const image of template.content.querySelectorAll('img')) {
          const src = image.getAttribute('src') || ''
          const alt = (image.alt || 'Image').replace(/[\[\]\n]/g, '')
          image.replaceWith(/^data:image\/(png|gif|jpeg|webp);base64,/i.test(src)
            ? '![' + alt + '](' + src + ')' : image.alt || src)
        }
        fallback = template.content.textContent.trim() || fallback
      }
      if (!files.length && !fallback) {
        const type = data.types.find(type => type.startsWith('text/'))
        if (!type || !(fallback = data.getData(type))) return false
      }
      event.preventDefault()
      const { from, to } = view.state.selection.main
      const anchors = [from, to].map(index => createRelativePositionFromTypeIndex(text, index))
      const limit = 5 * 1024 * 1024
      if (files.reduce((size, file) => size + file.size, 0) > limit) {
        alert('This paste is too large. Use a smaller file or image.')
        return true
      }
      Promise.all(files.map(fileMarkup)).then(parts => {
        if (!view.dom.isConnected) return
        const [start, end] = anchors.map(anchor => createAbsolutePositionFromRelativePosition(anchor, text.doc)?.index)
        if (start == null || end == null) return
        if (files.length && plain.trim() && !files.some(file => file.name === plain.trim())) parts.unshift(plain)
        const insert = (parts.length ? parts.join('\n') : fallback).replace(/\r\n?/g, '\n')
        const size = new TextEncoder().encode(text.toString().slice(0, start) + insert + text.toString().slice(end)).length
        if (size > limit) return alert('This would exceed the 5 MiB document limit for attachments.')
        view.dispatch({
          changes: { from: start, to: end, insert },
          selection: { anchor: start + insert.length },
          userEvent: 'input.paste', scrollIntoView: true
        })
      }).catch(() => alert('The clipboard file could not be read.'))
      return true
    }
  })]
}
