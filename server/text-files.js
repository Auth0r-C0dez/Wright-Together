import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { Doc } from 'yjs'
import { readable, safeStem, titleOf } from '../shared/content.js'

export function textFiles(folder, loadSnapshot) {
  // Tests and custom data directories must never touch the main project's copies.
  const output = process.env.DATA_DIR ? join(folder, 'text-files') : 'text-files'
  mkdirSync(output, { recursive: true })
  const metadata = id => join(folder, id + '.mirror')
  function previous(id) {
    if (!existsSync(metadata(id))) return null
    const saved = JSON.parse(readFileSync(metadata(id), 'utf8'))
    if (!saved.file.endsWith('.txt') || /[\\/:]/.test(saved.file)) throw new Error('Invalid text file metadata')
    return saved
  }
  function remove(id) {
    const old = previous(id)
    if (old) rmSync(join(output, old.file), { force: true })
    rmSync(metadata(id), { force: true })
  }
  function write(id, doc) {
    const source = doc?.getText('body').toString() || ''
    const stem = doc ? safeStem(titleOf(source, doc.getMap('settings'))) : 'Untitled'
    const old = previous(id)
    let file = old?.stem === stem ? old.file : stem + '.txt'
    const sameFile = name => name === old?.file || (process.platform === 'win32' &&
      name.toLowerCase() === old?.file.toLowerCase())
    let suffix = 2
    while (!sameFile(file) && existsSync(join(output, file))) {
      file = stem + ' (' + suffix++ + ').txt'
    }
    const tmp = join(folder, id + '.mirror.tmp')
    writeFileSync(tmp, readable(source), 'utf8')
    renameSync(tmp, join(output, file))
    if (file !== old?.file || stem !== old?.stem) {
      writeFileSync(tmp, JSON.stringify({ stem, file }))
      renameSync(tmp, metadata(id))
      if (old && !sameFile(file)) rmSync(join(output, old.file), { force: true })
    }
  }
  const ids = new Set(readdirSync(folder).filter(file => /^[0-9a-f-]{36}\.(owner|yjs)$/.test(file))
    .map(file => file.split('.')[0]))
  for (const id of ids) {
    const doc = new Doc()
    loadSnapshot(id, doc)
    write(id, doc)
    doc.destroy()
  }
  return { write, remove }
}
