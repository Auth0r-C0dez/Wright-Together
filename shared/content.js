import MarkdownIt from 'markdown-it'

// Only raster images and inert file downloads can be embedded. Never load
// external URLs when another participant opens a document or exports a PDF.
export const attachment = /(!?)\[([^\]\n]{1,150})\]\((data:(?:image\/(?:png|jpeg|gif|webp)|application\/octet-stream);base64,[a-zA-Z0-9+/=]+)\)/g
const raster = /^data:image\/(?:png|jpeg|gif|webp);base64,[a-zA-Z0-9+/=]+$/

export function readable(source) {
  return source.replace(attachment, (_, image, name) => '[' + (image ? 'Image' : 'File') + ': ' + name + ']')
}

export function titleOf(source, settings) {
  const name = settings.get('name')
  return typeof name === 'string' && name.trim()
    ? name.slice(0, 100)
    : readable(source).slice(0, 70).split('\n')[0].replace(/^#+\s+/, '').trim() || 'Untitled'
}

export function safeStem(title) {
  let stem = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().replace(/[. ]+$/, '') || 'Untitled'
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(stem)) stem = '_' + stem
  while (new TextEncoder().encode(stem).length > 220) stem = Array.from(stem).slice(0,-1).join('')
  return stem
}

const md = new MarkdownIt({ html: false })
const escape = md.utils.escapeHtml
function imageTag(name, url) {
  return raster.test(url)
    ? '<img alt="' + escape(name) + '" src="' + url + '">'
    : escape('[Image: ' + name + ']')
}
md.renderer.rules.image = (tokens, i) => imageTag(tokens[i].content, tokens[i].attrGet('src'))

export function renderDocument(source, markdown) {
  if (markdown) return md.render(source.replace(attachment, (full, image, name) => image ? full : '[File: ' + name + ']'))
  let result = ''
  let offset = 0
  for (const match of source.matchAll(attachment)) {
    result += escape(source.slice(offset, match.index))
    result += match[1] ? imageTag(match[2], match[3]) : escape('[File: ' + match[2] + ']')
    offset = match.index + match[0].length
  }
  return '<div class="plain">' + result + escape(source.slice(offset)) + '</div>'
}
