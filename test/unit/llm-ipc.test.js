import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { LLM } from '../../src/llm.js'

/**
 * Minimal fake of the parts of `IpcMain` / `IpcMainServiceWorker` the LLM uses.
 */
function createFakeIPC () {
  const handlers = new Map()
  return {
    handlers,
    handle (channel, listener) {
      handlers.set(channel, listener)
    },
    invoke (channel, ...args) {
      const listener = handlers.get(channel)
      if (!listener) throw new Error(`No handler for ${channel}`)
      return listener({}, ...args)
    }
  }
}

/**
 * Minimal fake of `Session.serviceWorkers`.
 */
function createFakeServiceWorkers () {
  const emitter = new EventEmitter()
  const workers = new Map()
  return {
    workers,
    on: emitter.on.bind(emitter),
    off: emitter.off.bind(emitter),
    getAllRunning () {
      return Object.fromEntries(workers)
    },
    getWorkerFromVersionID (versionId) {
      return workers.get(versionId)
    },
    /**
     * Simulate a worker starting to run.
     */
    startWorker (versionId, scope = 'https://example.com/') {
      const ipc = createFakeIPC()
      workers.set(versionId, { versionId, scope, ipc })
      emitter.emit('running-status-changed', { versionId, runningStatus: 'running' })
      emitter.emit('registration-completed', {}, { scope })
      return ipc
    },
    emit (event, ...args) {
      emitter.emit(event, ...args)
    }
  }
}

function createLLM ({ enabled = true } = {}) {
  const ipcMain = createFakeIPC()
  const config = {
    llm: {
      enabled,
      apiKey: 'ollama',
      model: 'test-model',
      baseURL: 'http://127.0.0.1:1/'
    }
  }
  const dialog = { showMessageBox: async () => ({ response: 2, checkboxChecked: false }) }
  const llm = new LLM({ config, ipcMain, dialog })
  return { llm, ipcMain, config }
}

describe('LLM.init', () => {
  test('registers all channels on ipcMain', () => {
    const { llm, ipcMain } = createLLM()
    // init is idempotent; call twice to be sure.
    llm.init()
    llm.init()
    assert.ok(ipcMain.handlers.size > 0)
    for (const channel of [
      'llm-supported', 'llm-chat', 'llm-complete',
      'llm-chat-stream', 'llm-complete-stream',
      'llm-iterate-next', 'llm-iterate-return'
    ]) {
      assert.ok(ipcMain.handlers.has(channel), `missing handler: ${channel}`)
    }
  })

  test('llm-supported is false when disabled', async () => {
    const { llm, ipcMain } = createLLM({ enabled: false })
    llm.init()
    assert.equal(await ipcMain.invoke('llm-supported'), false)
  })

  test('chat channels reject when disabled', async () => {
    const { llm, ipcMain } = createLLM({ enabled: false })
    llm.init()
    await assert.rejects(() => ipcMain.invoke('llm-chat', {}), /disabled/)
    await assert.rejects(() => ipcMain.invoke('llm-complete', {}), /disabled/)
    await assert.rejects(() => ipcMain.invoke('llm-chat-stream', {}), /disabled/)
    await assert.rejects(() => ipcMain.invoke('llm-complete-stream', {}), /disabled/)
  })

  test('iterate channels tolerate unknown iterators', async () => {
    const { llm, ipcMain } = createLLM()
    llm.init()
    await assert.rejects(() => ipcMain.invoke('llm-iterate-next', { id: 999 }), /Unknown Iterator/)
    // return is a no-op for unknown ids
    assert.equal(await ipcMain.invoke('llm-iterate-return', { id: 999 }), undefined)
  })
})

describe('LLM.addServiceWorkerIPC', () => {
  test('attaches handlers to workers that start after wiring', async () => {
    const { llm } = createLLM({ enabled: false })
    const serviceWorkers = createFakeServiceWorkers()
    llm.addServiceWorkerIPC({ serviceWorkers })

    const ipc = serviceWorkers.startWorker(1)
    for (const channel of [
      'llm-supported', 'llm-chat', 'llm-complete',
      'llm-chat-stream', 'llm-complete-stream',
      'llm-iterate-next', 'llm-iterate-return'
    ]) {
      assert.ok(ipc.handlers.has(channel), `missing handler on worker: ${channel}`)
    }
    // Worker-side handler behaves like the ipcMain one.
    assert.equal(await ipc.invoke('llm-supported'), false)
  })

  test('attaches handlers to workers already running', async () => {
    const { llm } = createLLM({ enabled: false })
    const serviceWorkers = createFakeServiceWorkers()
    serviceWorkers.workers.set(1, { versionId: 1, scope: 'https://a.test/', ipc: createFakeIPC() })
    llm.addServiceWorkerIPC({ serviceWorkers })

    const ipc = serviceWorkers.workers.get(1).ipc
    assert.ok(ipc.handlers.has('llm-supported'), 'pre-existing worker not wired')
  })

  test('re-attaches when a worker respawns with a new version ID', async () => {
    const { llm } = createLLM({ enabled: false })
    const serviceWorkers = createFakeServiceWorkers()
    llm.addServiceWorkerIPC({ serviceWorkers })

    serviceWorkers.startWorker(1)
    const first = serviceWorkers.workers.get(1).ipc
    assert.ok(first.handlers.has('llm-supported'))

    // Simulate stop + respawn under a new version.
    serviceWorkers.workers.delete(1)
    serviceWorkers.emit('running-status-changed', { versionId: 1, runningStatus: 'stopped' })
    const second = serviceWorkers.startWorker(2)
    assert.ok(second.handlers.has('llm-supported'), 'respawned worker not wired')
  })

  test('ignores non-running status changes', () => {
    const { llm } = createLLM({ enabled: false })
    const serviceWorkers = createFakeServiceWorkers()
    let attached = 0
    const fakeGet = (versionId) => {
      attached++
      return { versionId, ipc: createFakeIPC() }
    }
    serviceWorkers.getWorkerFromVersionID = fakeGet
    llm.addServiceWorkerIPC({ serviceWorkers })
    assert.equal(attached, 0)
    serviceWorkers.emit('running-status-changed', { versionId: 5, runningStatus: 'stopped' })
    assert.equal(attached, 0)
  })
})
