import { describe, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import electron from 'electron'

const { app, BrowserWindow } = electron
const __dirname = fileURLToPath(new URL('.', import.meta.url))

const FIXTURE = join(__dirname, '..', 'fixtures', 'omni-box-fixture.html')

/**
 * Type `value` into the omnibox input and submit the form, resolving with the
 * URL of the `navigate` event the component dispatches (or null on timeout).
 * @param {import('electron').BrowserWindow} win
 * @param {string} value
 */
async function submit (win, value) {
  return win.webContents.executeJavaScript(`
    new Promise((resolve) => {
      const box = document.querySelector('omni-box')
      const timer = setTimeout(() => resolve(null), 2000)
      box.addEventListener('navigate', (e) => {
        clearTimeout(timer)
        resolve(e.detail.url)
      }, { once: true })
      box.input.value = ${JSON.stringify(value)}
      box.form.requestSubmit()
    })
  `)
}

describe('omni-box (electron)', () => {
  /** @type {import('electron').BrowserWindow | undefined} */
  let win

  before(async () => {
    await app.whenReady()
    win = new BrowserWindow({ show: false })
    win.loadFile(FIXTURE)
    await once(win.webContents, 'dom-ready')
    // Module scripts are deferred; give the custom element a tick to upgrade.
    await new Promise((r) => setTimeout(r, 100))
  })

  after(() => {
    if (win && !win.isDestroyed()) win.close()
    app.quit()
  })

  test('dispatches navigate with https:// for bare domains', async () => {
    assert.ok(win)
    const url = await submit(win, 'example.com')
    assert.equal(url, 'https://example.com')
  })

  test('dispatches navigate with http:// for bare localhost', async () => {
    assert.ok(win)
    const url = await submit(win, 'localhost:8080')
    assert.equal(url, 'http://localhost:8080')
  })

  test('passes through absolute URLs unchanged', async () => {
    assert.ok(win)
    const url = await submit(win, 'https://example.org/path?q=1')
    assert.equal(url, 'https://example.org/path?q=1')
  })

  test('falls back to a web search for non-URL text', async () => {
    assert.ok(win)
    const url = await submit(win, 'hello world')
    assert.equal(url, 'https://search.example/?q=hello%20world')
  })
})