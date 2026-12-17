import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
import { renderDocument, titleOf } from '../shared/content.js'

const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium-browser'
].find(path => path && existsSync(path))

let busy = false
export async function exportPdf(res, doc, authorized) {
  if (busy || !doc) return res.writeHead(503).end('Connect and retry in a moment.')
  busy = true
  let browser
  try {
    const settings = doc.getMap('settings')
    const source = doc.getText('body').toString()
    const body = renderDocument(source, settings.get('format') === 'md')
    const title = titleOf(source, settings).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    const family = settings.get('font') === 'mono' ? 'Consolas, monospace' :
      settings.get('font') === 'sans' ? 'Arial, sans-serif' : 'Georgia, serif'
    const color = String(settings.get('color'))
    const style = settings.get('style')
    const size = Math.max(14, Math.min(32, Number(settings.get('size')) || 18))
    browser = await chromium.launch({ executablePath, headless: true })
    const page = await browser.newPage({ javaScriptEnabled: false, offline: true })
    await page.route('**/*', route => route.abort())
    await page.setContent(`<!doctype html><meta charset="utf-8"><title>${title}</title>
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
      <style>
        body { font-family:${family}; font-size:${size * 0.73}pt; line-height:1.55;
          color:${/^#[0-9a-f]{6}$/i.test(color) ? color : '#242827'};
          font-weight:${['bold','both'].includes(style) ? 'bold' : 'normal'};
          font-style:${['italic','both'].includes(style) ? 'italic' : 'normal'};
          margin:0; overflow-wrap:anywhere; print-color-adjust:exact }
        h1,h2,h3,h4 { line-height:1.22; break-after:avoid }
        body > :first-child { margin-top:0 }
        img { display:block; max-width:100%; max-height:235mm; margin:12pt 0; break-inside:avoid }
        .plain,pre { white-space:pre-wrap }
        pre,blockquote { background:#f3f7f5; padding:12pt; margin:12pt 0 }
        blockquote { border-left:3pt solid #146756 }
        a { color:#146756 }
        table { border-collapse:collapse; table-layout:fixed; width:100% }
        td,th { padding:6pt; border:1px solid #ccd5d0 }
        tr { break-inside:avoid }
      </style>${body}`)
    const pdf = await page.pdf({
      format: 'A4', printBackground: true, displayHeaderFooter: true,
      margin: { top: '18mm', bottom: '20mm', left: '19mm', right: '19mm' },
      headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;text-align:center;color:#697871;font:10px Arial"><span class="pageNumber"></span> / <span class="totalPages"></span></div>'
    })
    await browser.close()
    browser = null
    if (!authorized()) return res.writeHead(403).end()
    res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment' })
    res.end(pdf)
  } catch (error) {
    console.error('PDF export failed:', error.message)
    res.writeHead(500).end('PDF export needs Edge or Chrome on the host. Check CHROME_PATH.')
  } finally {
    await browser?.close().catch(() => {})
    busy = false
  }
}
