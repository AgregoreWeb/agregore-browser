import { ipcMain as ElectronIpcMain, dialog as ElectronDialog } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** @import {ConfigData} from './config.js' */

/**
 * @typedef {object} ChatMessage
 * @property {'system' | 'user' | 'assistant'} role
 * @property {string} content
 */

/**
 * @typedef {object} ChatOptions
 * @property {ChatMessage[]} [messages]
 * @property {number} [temperature]
 * @property {number} [maxTokens]
 * @property {string[]} [stop]
 */

/**
 * @typedef {object} CompleteOptions
 * @property {string} [prompt]
 * @property {number} [temperature]
 * @property {number} [maxTokens]
 * @property {string[]} [stop]
 */

const __dirname = fileURLToPath(new URL('./', import.meta.url))

/**
 * LLM (Ollama / OpenAI-compatible) integration.
 *
 * Takes the live config value plus the electron `ipcMain` / `dialog` bindings
 * so it can be constructed with mocks in tests. The IPC handlers that expose
 * this to the renderer are registered in {@link LLM.init} rather than at
 * import time.
 */
export class LLM {
  /** @type {ConfigData} */
  #config

  /** @type {import('electron').IpcMain} */
  #ipcMain

  /** @type {import('./types.js').ElectronDialog} */
  #dialog

  /** @type {import('./window.js').CreateWindowFN | null} */
  #createWindow = null

  /** @type {boolean} */
  #isInitialized = false

  /** @type {boolean} */
  #handlersRegistered = false

  /** @type {Map<number, AsyncIterator<{ choices: Array<{ delta: object, text?: string }> }>>} */
  #inProgress = new Map()

  /** @type {number} */
  #streamId = 1

  /**
   * @param {object} deps
   * @param {ConfigData} deps.config
   * @param {import('electron').IpcMain} [deps.ipcMain]
   * @param {import('./types.js').ElectronDialog} [deps.dialog]
   */
  constructor ({ config, ipcMain = ElectronIpcMain, dialog = ElectronDialog }) {
    this.#config = config
    this.#ipcMain = ipcMain
    this.#dialog = dialog
  }

  /**
   * Register the IPC handlers that expose the LLM to the renderer.
   */
  init () {
    if (this.#handlersRegistered) return
    this.#handlersRegistered = true

    this.#ipcMain.handle('llm-supported', async (event) => {
      if (!this.#config.llm.enabled) return false
      return this.isSupported()
    })

    this.#ipcMain.handle('llm-chat', async (event, args) => {
      if (!this.#config.llm.enabled) return Promise.reject(new Error('LLM API is disabled'))
      return this.chat(args)
    })

    this.#ipcMain.handle('llm-complete', async (event, args) => {
      if (!this.#config.llm.enabled) return Promise.reject(new Error('LLM API is disabled'))
      return this.complete(args)
    })

    this.#ipcMain.handle('llm-chat-stream', async (event, args) => {
      if (!this.#config.llm.enabled) return Promise.reject(new Error('LLM API is disabled'))
      const id = this.#streamId++
      const iterator = this.chatStream(args)
      this.#inProgress.set(id, iterator)
      return { id }
    })

    this.#ipcMain.handle('llm-complete-stream', async (event, args) => {
      if (!this.#config.llm.enabled) return Promise.reject(new Error('LLM API is disabled'))
      const id = this.#streamId++
      const iterator = this.completeStream(args)
      this.#inProgress.set(id, iterator)
      return { id }
    })

    this.#ipcMain.handle('llm-iterate-next', async (event, args) => {
      const { id } = args
      const iterator = this.#inProgress.get(id)
      if (!iterator) throw new Error('Unknown Iterator')
      const { done, value } = await iterator.next()
      if (done) this.#inProgress.delete(id)
      return { done, value }
    })

    this.#ipcMain.handle('llm-iterate-return', async (event, args) => {
      const { id } = args
      const iterator = this.#inProgress.get(id)
      if (!iterator) return
      // `return` is optional on the AsyncIterator type but always present on
      // the generators we store here.
      await iterator.return?.()
    })
  }

  /**
   * @param {import('./window.js').CreateWindowFN} create
   */
  setCreateWindow (create) {
    this.#createWindow = create
  }

  /**
   * @param {import('electron').Session} session
   */
  addPreloads (session) {
    const filePath = path.join(__dirname, 'llm-preload.js')
    session.registerPreloadScript({
      type: 'frame',
      id: 'agregore-llm-frame',
      filePath
    })
    session.registerPreloadScript({
      type: 'service-worker',
      id: 'agregore-llm-worker',
      filePath
    })
  }

  async isSupported () {
    if (!this.#config.llm.enabled) return false
    const has = await this.#hasModel()
    if (has) return true
    return (this.#config.llm.apiKey === 'ollama')
  }

  async #ensureInitialized () {
    if (!this.#config.llm.enabled) throw new Error('LLM API is disabled')
    if (this.#isInitialized) return
    // TODO: prompt for download
    if (this.#config.llm.apiKey === 'ollama') {
      try {
        await this.#listModels()
      } catch {
        await this.#showNeedsOllama()
        throw new Error('LLM API needs system service install')
      }

      const has = await this.#hasModel()
      if (!has) {
        await this.#confirmPull()
        await this.#pullModel()
        await this.#notifyPullDone()
      }
    }
    this.#isInitialized = true
  }

  /**
   * @returns {Promise<Array<{ id: string }>>}
   */
  async #listModels () {
    const { data } = await this.#get('./models', 'Unable to list models')
    return data
  }

  async #showNeedsOllama () {
    const { response, checkboxChecked } = await this.#dialog.showMessageBox({
      title: 'Set up Ollama',
      message: 'Agregore needs a local install of Ollama in order to use AI features. Since it has not been detected, would you like help installing it, or would you like to go configure the settings to use another endpoint?',
      buttons: ['Show Help', 'Configure', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      checkboxLabel: 'Remember this choice'
    })

    if (response === 2) {
      if (checkboxChecked) {
        this.#config.llm.enabled = false
      }
      throw new Error('Cannot use LLM, user denied help')
    }
    if (response === 0) {
      await this.#createWindow?.('hyper://agregore.mauve.moe/docs/ai#setting-up-ollama')
    }
    if (response === 1) {
      await this.#createWindow?.('agregore://settings#llm')
    }
  }

  async #confirmPull () {
    const { response, checkboxChecked } = await this.#dialog.showMessageBox({
      title: 'Download AI Model?',
      message: 'Agregore wants to download a large language model to allow websites to use AI features. This can take a few minutes and can take several gigabytes of internet. Do you want to allow this?',
      buttons: ['Yes', 'No'],
      defaultId: 0,
      cancelId: 1,
      checkboxLabel: 'Remember this choice'
    })

    if (response === 1) {
      if (checkboxChecked) {
        this.#config.llm.enabled = false
      }
      throw new Error('Cannot use LLM, user denied download')
    }
  }

  async #notifyPullDone () {
    await this.#dialog.showMessageBox({
      title: 'AI Model Downloaded',
      message: `Agregore has finished downloading the large lanfguage model. You can clear it by running 'ollama rm ${this.#config.llm.model}'`
    })
  }

  async #pullModel () {
    await this.#post('/api/pull', {
      name: this.#config.llm.model
    }, `Unable to pull model ${this.#config.llm.model}`, false)
  }

  async #hasModel () {
    try {
      const models = await this.#listModels()

      return !!models.find(({ id }) => id === this.#config.llm.model)
    } catch (e) {
      console.error(e.stack)
      return false
    }
  }

  /**
   * @param {ChatOptions} [options]
   */
  async chat ({
    messages = [],
    temperature,
    maxTokens,
    stop
  } = {}) {
    await this.#ensureInitialized()
    const { choices } = await this.#post('./chat/completions', {
      messages,
      model: this.#config.llm.model,
      temperature,
      max_tokens: maxTokens,
      stop
    }, 'Unable to generate completion')

    return choices[0].message
  }

  /**
   * @param {CompleteOptions} [options]
   */
  async complete ({
    prompt,
    temperature,
    maxTokens,
    stop
  } = {}) {
    await this.#ensureInitialized()
    const { choices } = await this.#post('./completions', {
      prompt,
      model: this.#config.llm.model,
      temperature,
      max_tokens: maxTokens,
      stop
    }, 'Unable to generate completion')

    return choices[0].text
  }

  /**
   * @param {ChatOptions} [options]
   */
  async * chatStream ({
    messages = [],
    temperature,
    maxTokens,
    stop
  } = {}) {
    await this.#ensureInitialized()
    for await (const { choices } of this.#stream('./chat/completions', {
      messages,
      model: this.#config.llm.model,
      temperature,
      max_tokens: maxTokens,
      stop
    }, 'Unable to generate completion')) {
      yield choices[0].delta
    }
  }

  /**
   * @param {CompleteOptions} [options]
   */
  async * completeStream ({
    prompt,
    temperature,
    maxTokens,
    stop
  } = {}) {
    await this.#ensureInitialized()

    for await (const { choices } of this.#stream('./completions', {
      prompt,
      model: this.#config.llm.model,
      temperature,
      max_tokens: maxTokens,
      stop
    }, 'Unable to generate completion')) {
      yield choices[0].text
    }
  }

  /**
   *
   * @param {string} path
   * @param {Record<string, any>} data
   * @param {string} [errorMessage]
   */
  async * #stream (path, data = {}, errorMessage = 'Unable to stream') {
    const url = new URL(path, this.#config.llm.baseURL).href
    if (!data.stream) data.stream = true

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf8',
        Authorization: `Bearer ${this.#config.llm.apiKey}`
      },
      body: JSON.stringify(data)
    })

    if (!response.ok) {
      throw new Error(`${errorMessage} ${await response.text()}`)
    }
    if (!response.body) {
      throw new Error('No body in response')
    }

    const decoder = new TextDecoder('utf-8')
    let remaining = ''

    const reader = response.body.getReader()

    for await (const chunk of iterate(reader)) {
      remaining += decoder.decode(chunk)
      const lines = remaining.split('data: ')
      remaining = lines.splice(-1)[0]

      yield * lines
        .filter((line) => !!line)
        .map((line) => JSON.parse(line))
    }
  }

  /**
   * @param {string} path
   * @param {string} errorMessage
   * @param {boolean} [parseBody]
   * @returns
   */
  async #get (path, errorMessage, parseBody = true) {
    const url = new URL(path, this.#config.llm.baseURL).href

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${this.#config.llm.apiKey}`
      }
    })

    if (!response.ok) {
      throw new Error(`${errorMessage} ${await response.text()}`)
    }

    if (parseBody) {
      return await response.json()
    } else {
      return await response.text()
    }
  }

  /**
   *
   * @param {string} path
   * @param {any} data
   * @param {string} errorMessage
   * @param {boolean} [shouldParse]
   * @returns
   */
  async #post (path, data, errorMessage, shouldParse = true) {
    const url = new URL(path, this.#config.llm.baseURL).href

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf8',
        Authorization: `Bearer ${this.#config.llm.apiKey}`
      },
      body: JSON.stringify(data)
    })

    if (!response.ok) {
      throw new Error(`${errorMessage} ${await response.text()}`)
    }

    if (shouldParse) {
      return await response.json()
    }
    return await response.text()
  }
}

/**
 * @param {ReadableStreamDefaultReader} reader
 * @returns
 */
async function * iterate (reader) {
  while (true) {
    const { done, value } = await reader.read()
    if (done) return
    yield value
  }
}
