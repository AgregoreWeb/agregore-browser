import { describe, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import electron from 'electron'

const { app, BrowserWindow, session } = electron
const __dirname = fileURLToPath(new URL('.', import.meta.url))

const FIXTURES = join(__dirname, '..', 'fixtures')
const MIME = { '.html': 'text/html', '.js': 'text/javascript' }

// Service workers cannot be registered from file:// URLs, so serve the
// fixture over a throwaway localhost HTTP server.
const server = http.createServer(async (req, res) => {
  try {
    const path = req.url === '/' ? '/sw-llm-fixture.html' : req.url.split('?')[0]
    const body = await readFile(join(FIXTURES, path))
    res.writeHead(200, { 'Content-Type': MIME[extname(path)] ?? 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404)
    res.end()
  }
})

/**
 * Build a minimal LLM-shaped object with a fake config so no network or
 * Ollama install is needed.
 */
async function createTestLLM () {
  const { LLM } = await import('../../src/llm.js')
  const config = {
    llm: {
      enabled: true,
      apiKey: 'no-key',
      model: 'test-model',
      baseURL: 'http://127.0.0.1:1/'
    }
  }
  const dialog = { showMessageBox: async () => ({ response: 2, checkboxChecked: false }) }
  const llm = new LLM({ config, dialog })
  llm.init()
  return llm
}

describe('llm in service workers (electron)', () => {
  /** @type {BrowserWindow | undefined} */
  let win
  /** @type {string} */
  let origin

  before(async () => {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    origin = `http://127.0.0.1:${server.address().port}`

    await app.whenReady()

    // Isolated partition so preload registrations don't leak into the
    // default session (or other tests).
    const testSession = session.fromPartition('sw-llm-test', { storage: false } ?? undefined)

    const llm = await createTestLLM()
    llm.addPreloads(testSession)
    llm.addServiceWorkerIPC(testSession)

    win = new BrowserWindow({ show: false, webPreferences: { partition: 'sw-llm-test' } })
    await win.loadURL(origin)
  })

  after(() => {
    if (win && !win.isDestroyed()) win.close()
    server.close()
    app.quit()
  })

  test('installs global llm API in renderer frames', async () => {
    assert.ok(win)
    const result = await win.webContents.executeJavaScript(`({
      hasLLM: typeof llm === 'object' && llm !== null,
      hasBridge: typeof _agregoreLLM === 'object' && _agregoreLLM !== null
    })`)
    assert.equal(result.hasLLM, true, 'global llm missing in frame')
    assert.equal(result.hasBridge, true, 'global _agregoreLLM missing in frame')
  })

  test('installs global llm API in service workers', async () => {
    assert.ok(win)
    const result = await win.webContents.executeJavaScript(`
      (async () => {
        const registration = await navigator.serviceWorker.register('/sw-llm-worker.js', { scope: '/' })
        await navigator.serviceWorker.ready
        const sw = registration.active ?? registration.installing ?? registration.waiting
        return await new Promise((resolve, reject) => {
          const channel = new MessageChannel()
          const timer = setTimeout(() => reject(new Error('service worker did not respond')), 5000)
          channel.port1.onmessage = (event) => {
            clearTimeout(timer)
            resolve(event.data)
          }
          sw.postMessage({ probe: true }, [channel.port2])
        })
      })()
    `)
    assert.equal(result.error, null, `service worker llm call failed: ${result.error}`)
    assert.equal(result.hasBridge, true, '_agregoreLLM missing in service worker')
    assert.equal(result.hasLLM, true, 'global llm missing in service worker (executeInMainWorld failed?)')
    assert.equal(result.supported, false, 'llm.isSupported should answer false with this config')
  })
})
