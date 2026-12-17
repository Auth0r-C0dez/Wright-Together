const $ = id => document.getElementById(id)

export function setupSharing(deleted) {
  async function options() {
    const response = await fetch(location.pathname, { headers: { Accept: 'application/json' } })
    if (response.status === 410) return deleted()
    if (response.status === 404) return deleted(true)
    if (!response.ok) throw new Error('Could not load sharing options')
    const details = await response.json()
    $('delete').hidden = !details.canDelete
    if (details.guest) {
      for (const el of document.querySelectorAll('.new, #open, #share')) el.hidden = true
    }
    return details
  }
  options().catch(console.error)
  const network = $('network')
  let generation = 0
  async function connect() {
    const attempt = ++generation
    const selection = network.value
    const relay = selection === 'relay'
    $('hint').textContent = relay ? 'Creating an internet link…' : 'Creating a guest link…'
    $('link').value = ''
    $('copy').disabled = true
    $('copy').textContent = 'Connecting…'
    try {
      const response = await fetch(location.pathname, {
        method: 'POST', headers: { 'X-Solo-Relay': relay ? 'yes' : 'no' }
      })
      if (!response.ok) throw new Error()
      const { origin, path } = await response.json()
      if (attempt !== generation) return
      $('revoke').hidden = false
      $('link').value = (origin || selection) + path
      $('hint').textContent = relay ? 'Keep this computer awake and Wright Together running.' : network.selectedOptions[0].dataset.hint
      $('copy').textContent = 'Copy link'
    } catch {
      if (attempt !== generation) return
      $('hint').textContent = 'Link unavailable. Retry or choose another network.'
      $('copy').textContent = 'Retry'
    } finally {
      if (attempt === generation) $('copy').disabled = false
    }
  }
  network.onchange = connect
  $('share').onclick = async () => {
    try {
      const details = await options()
      if (!details || details.guest) return
      $('revoke').hidden = !details.sharing
      network.replaceChildren()
      function add(label, origin, hint) {
        if (Array.from(network.options).some(option => option.value === origin)) return
        const option = new Option(label, origin)
        option.dataset.hint = hint
        network.add(option)
      }
      if (details.tunnel && details.canDelete) add('Internet', 'relay', '')
      if (details.internet) add('Internet', details.internet, 'Keep the server running while sharing.')
      for (const origin of details.lan || []) {
        add('Same Wi-Fi · ' + new URL(origin).hostname, origin, 'Connect both devices to the same local network.')
      }
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
      add(local ? 'This device' : 'Current address', location.origin,
        local ? 'Only works on this device.' : 'Both devices must be able to reach this address.')
      network.onchange()
      $('invite').showModal()
    } catch {
      alert('Reconnect to the server before sharing.')
    }
  }
  $('revoke').onclick = async () => {
    try {
      const response = await fetch(location.pathname, { method: 'PATCH' })
      if (!response.ok) throw new Error()
      generation++
      $('link').value = ''
      $('invite').close()
    } catch {
      alert('Could not stop sharing. Check the server connection.')
    }
  }
  $('copy').onclick = async () => {
    if (!$('link').value) return connect()
    try {
      await navigator.clipboard.writeText($('link').value)
      $('copy').textContent = 'Copied!'
    } catch {
      $('link').select()
      $('copy').textContent = document.execCommand('copy') ? 'Copied!' : 'Select Copy in your browser'
    }
  }
}
