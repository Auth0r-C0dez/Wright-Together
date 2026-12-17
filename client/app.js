import { setupSidebar } from './sidebar.js'
import { setupImport } from './files.js'

const $ = id => document.getElementById(id)
$('menu').onclick = () => document.body.classList.toggle('toggle')
if (!location.pathname.startsWith('/s/')) {
  setupSidebar()
  setupImport()
}

if (location.pathname === '/library') {
  document.body.classList.add('library')
  $('library').hidden = false
  $('title').textContent = 'Documents'
  $('profile').hidden = true
} else {
  import('./editor.js')
}
