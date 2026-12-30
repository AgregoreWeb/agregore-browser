import { describe, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import electron from 'electron'

import { WindowManager } from '../../src/window.js'

const { app, session } = electron
const __dirname = fileURLToPath(new URL('.', import.meta.url))

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'show-fixture.html')

const SHOW_TIMEOUT = 15000

/** Wait until predicate is true or timeout. */
async function waitFor (fn, describeWhat) {
  const start = Date.now()
  while (Date.now() - start < SHOW_TIMEOUT) {
    if (fn()) return Date.now() - start
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error(`Timed out after ${SHOW_TIMEOUT}ms waiting for ${describeWhat}`)
}

describe('window show on reopen (electron)', () => {
  /** @type {WindowManager} */
  let manager
  /** @type {string} */
  let persistTo

  before(async () => {
    await app.whenReady()
    fs.writeFileSync(FIXTURE, '<!doctype html><title>show fixture</title><p>hello</p>')
    persistTo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'agregore-show-')), 'lastOpened.json')
    fs.writeFileSync(persistTo, JSON.stringify([0, 1, 2, 3].map((i) => ({
      url: `${pathToFileURL(FIXTURE).href}?n=${i}`,
      position: [0, 0],
      size: [634, 1042],
      scrollOffset: 0
    }))))
    manager = new WindowManager({ config: {}, persistTo })
  })

  after(() => {
    manager.close()
    try { fs.unlinkSync(FIXTURE) } catch {}
    app.exit(0)
  })

  test('openSaved shows every window', async () => {
    const windows = await manager.openSaved()
    assert.equal(windows.length, 4)

    for (const w of windows) {
      try {
        const ms = await waitFor(() => w.window.isVisible(), `window ${w.id} to be visible`)
        console.log(`window ${w.id}: visible after ${ms}ms`)
      } catch (e) {
        console.error(`window ${w.id}: NOT VISIBLE | view url =`, w.web.getURL())
        throw e
      }
    }
  })

  test('window with stalled content still becomes visible', async () => {
    // Simulate a protocol handler that is invoked but never delivers a
    // response (e.g. hypercore-fetch waiting on a feed that never seeds).
    // No terminal load event ever fires for the view, so the window relies
    // on the frame-chrome dom-ready fallback to become visible.
    const webSession = session.fromPartition('persist:web-content')
    webSession.protocol.handle('stall', () => new Promise(() => {}))

    const stalled = manager.open({ url: 'stall://feed' })
    const ms = await waitFor(() => stalled.window.isVisible(), 'stalled window to be visible')
    console.log(`stalled window visible after ${ms}ms | view url =`, stalled.web.getURL())
  })

  test('window with failed load becomes visible', async () => {
    // Connection refused on a closed port -> did-fail-load.
    const failing = manager.open({ url: 'https://127.0.0.1:1/' })
    const ms = await waitFor(() => failing.window.isVisible(), 'failed window to be visible')
    console.log(`failed window visible after ${ms}ms | view url =`, failing.web.getURL())
  })
})