import {
  BrowserWindow as ElectronBrowserWindow,
  BrowserView as ElectronBrowserView,
  ipcMain as ElectronIpcMain,
  app as ElectronApp
} from 'electron'
import path from 'node:path'
import EventEmitter from 'node:events'
import { fileURLToPath } from 'node:url'

import fs from 'fs-extra'

const IS_DEBUG = process.env.NODE_ENV === 'debug'

const __dirname = fileURLToPath(new URL('./', import.meta.url))

const MAIN_PAGE = path.join(__dirname, './ui/index.html')
const LOGO_FILE = path.join(__dirname, './../build/icon-small.png')

const DEFAULT_SAVE_INTERVAL = 30 * 1000

const BACKGROUND_WHITE = `html {
  background: #FAFAFA;
}`

// See if we have any stylesheets with rules
// If not manually inject styles to be like Agregore
// If there are styles but no background, set it white
function SHOULD_INJECT_CSS () {
  // @ts-ignore
  const hasSheetWithRules = [...document.styleSheets]
    .filter((sheet) => {
      try {
        // eslint-disable-next-line
        sheet.cssRules
        return true
      } catch {
        return false
      }
    }).length
  // @ts-ignore
  const hasInlineStyles = !!(document.querySelector('[style]'))

  const hasStyles = hasSheetWithRules || hasInlineStyles

  if (!hasStyles) return 1

  // @ts-ignore
  const { backgroundColor, color: rootColor } = window.getComputedStyle(document.documentElement)
  // They set a background color, keep their styles
  if (backgroundColor !== 'rgba(0, 0, 0, 0)') return 0

  // @ts-ignore
  const checkElement = document.querySelector('p,span') || document.body
  // @ts-ignore
  const { color } = window.getComputedStyle(checkElement)
  if (color === rootColor) {
  // They didn't set a font color at all
    return 0
  } else {
  // They set a color but assumed a white background
  // Set the body background to `#F2F2F2`
    return -1
  }
}

const WINDOW_METHODS = [
  'goBack',
  'goForward',
  'reload',
  'focus',
  'loadURL',
  'getURL',
  'findInPage',
  'stopFindInPage',
  'setBounds',
  'searchHistoryStart',
  'searchHistoryNext',
  'listExtensionActions',
  'clickExtensionAction'
]

const BLINK_FLAGS = [
  'WebBluetooth',
  'WebBluetoothGetDevices',
  'WebBluetoothRemoteCharacteristicNewWriteValue',
  'WebBluetoothWatchAdvertisements',
  'CSSModules'
].join(',')

async function * DEFAULT_SEARCH () {

}

async function DEFAULT_LIST_ACTIONS () {
  return []
}

/** @typedef {(url?:string, options?: OpenWindowOptions) => Promise<Window>|Window} CreateWindowFN */

/**
 * @typedef {object} SavedWindowOptions
 * @property {string} url
 * @property {[number,number]} position
 * @property {[number, number]} size
 * @property {number} scrollOffset
 * @property {boolean} [readerMode]
*/

/**
 * @typedef {object} WindoManagerOptions
 * @property {import('./config.js').ConfigData} config
 * @property {typeof import('./history.js').search} [onSearch]
 * @property {(win: Window) => Promise<import('./extensions/index.js').ActionItem[]>} [listActions]
 * @property {(win: Window) => Promise<void>} [restoreReaderMode]
 * @property {string} [persistTo]
 * @property {number} [saverInterval]
 * @property {import('electron').App} [app]
 * @property {import('electron').IpcMain} [ipcMain]
 * @property {typeof import('electron').BrowserWindow} [BrowserWindow]
 * @property {typeof import('electron').BrowserView} [BrowserView]
 */

/**
 * @typedef {object} WindowOptions
 * @property {import('./config.js').ConfigData} config
 * @property {typeof import('./history.js').search} [onSearch]
 * @property {(win: Window) => Promise<import('./extensions/index.js').ActionItem[]>} [listActions]
 * @property {import('electron').BrowserView} [view]
 * @property {typeof import('electron').BrowserWindow} [BrowserWindow]
 * @property {typeof import('electron').BrowserView} [BrowserView]
 * @property {number} [width]
 * @property {number} [height]
 * @property {number} [x]
 * @property {number} [y]
 * @property {string} [url]
 * @property {boolean} [noFocus]
 * @property {boolean} [noNav]
 * @property {boolean} [popup]
 * @property {boolean} [rawFrame]
 * @property {boolean} [autoResize]
 * @property {boolean} [autoHideMenuBar]
 * @property {string} [searchProvider]
 * @property {number} [openerTabId]
 */

/**
 * Options accepted by `WindowManager.open()` / {@link CreateWindowFN}. Same
 * as {@link WindowOptions}, minus `config`, which the window manager always
 * injects itself.
 * @typedef {Omit<WindowOptions, 'config'>} OpenWindowOptions
 */

export class WindowManager extends EventEmitter {
  /** @type {import('electron').IpcMain} */
  #ipcMain

  /** @type {typeof import('electron').BrowserWindow} */
  #BrowserWindow

  /** @type {typeof import('electron').BrowserView} */
  #BrowserView

  /** @type {import('./config.js').ConfigData} */
  #config

  /**
   *
   * @param {WindoManagerOptions} options
   */
  constructor ({
    config,
    onSearch = DEFAULT_SEARCH,
    listActions = DEFAULT_LIST_ACTIONS,
    restoreReaderMode = async () => {},
    persistTo,
    saverInterval = DEFAULT_SAVE_INTERVAL,
    app = ElectronApp,
    ipcMain = ElectronIpcMain,
    BrowserWindow = ElectronBrowserWindow,
    BrowserView = ElectronBrowserView
  }) {
    super()
    this.#config = config
    this.#ipcMain = ipcMain
    this.#BrowserWindow = BrowserWindow
    this.#BrowserView = BrowserView
    this.windows = new Set()
    this.onSearch = onSearch
    this.listActions = listActions
    this.restoreReaderMode = restoreReaderMode
    this.persistTo = persistTo ?? path.join(app.getPath('userData'), 'lastOpened.json')
    this.saverTimer = null
    this.saverInterval = saverInterval

    for (const method of WINDOW_METHODS) {
      this.relayMethod(method)
    }
  }

  /**
   * @param {OpenWindowOptions} [opts]
   */
  open (opts = {}) {
    const { onSearch, listActions } = this
    const window = new Window({
      config: this.#config,
      onSearch,
      listActions,
      BrowserWindow: this.#BrowserWindow,
      BrowserView: this.#BrowserView,
      ...opts
    })

    if (IS_DEBUG) console.log('created window', window.id)
    this.windows.add(window)
    window.once('close', () => {
      this.windows.delete(window)
      this.emit('close', window)
    })
    window.on('navigating', () => {
      this.restartSaver()
    })
    this.emit('open', window)

    window.load()

    return window
  }

  /**
   * Relay from IPCMain to window methods
   * @param {string} name Name of the method to relay
   */
  relayMethod (name) {
    this.#ipcMain.handle(`agregore-window-${name}`, ({ sender }, ...args) => {
      const { id } = sender
      if (IS_DEBUG) console.log('<-', id, name, '(', args, ')')
      const window = this.get(id)
      if (!window) return console.warn(`Got method ${name} from invalid frame ${id}`)
      return window[name](...args)
    })
  }

  /**
   * @param {number?} tabId
   */
  reloadBrowserActions (tabId) {
    for (const window of this.all) {
      if (tabId) {
        if (window.web.id === tabId) {
          window.send('browser-actions-changed')
        }
      } else {
        window.send('browser-actions-changed')
      }
    }
  }

  /**
   * Get window by ID
   * @param {number} id
   * @returns
   */
  get (id) {
    for (const window of this.windows) {
      if (window.id === id) return window
    }
    return null
  }

  get all () {
    return [...this.windows.values()]
  }

  /**
   * @param {object} themeVars
   */
  async updateThemeVars (themeVars) {
    const setVars = Object.entries(themeVars)
      .map(([key, value]) => `document
  .documentElement
  .style.setProperty('--ag-theme-${key}', '${value}')`)
      .join('\n')

    console.log({ setVars })
    await Promise.all(this.all.map((window) => Promise.all([
      window.web.executeJavaScript(setVars),
      window.window.webContents.executeJavaScript(setVars)
    ]))
    )
  }

  /**
   * @param {string} searchProvider
   */
  updateSearchProvider (searchProvider) {
    for (const window of this.all) {
      window.updateSearchProvider(searchProvider)
    }
  }

  async saveOpened () {
    console.log('Saving open windows')
    /**
     * @type {SavedWindowOptions[]}
     */
    let urls = []
    await Promise.all(this.all.map(async (window) => {
      // We don't need to save popups from extensions
      if (window.rawFrame) return
      const url = window.web.getURL()
      if (!url) return
      const position = window.window.getPosition()
      const size = window.window.getSize()
      const scrollOffset = await window.web.executeJavaScript('window.pageYOffset')
      const readerMode = await window.web.executeJavaScript('!!window.AGREGORE_IN_READER_MODE')
        .catch(() => false)
      urls.push({ url, position, size, scrollOffset, readerMode })
    }))

    if (urls.length === 1) urls = []
    fs.outputJsonSync(this.persistTo, urls)
  }

  async openSaved () {
    const saved = await this.loadSaved()

    return saved.map((info) => {
      console.log('About to open', info)
      /** @type {OpenWindowOptions} */
      const options = {
        noFocus: true
      }

      const { url, position, size, scrollOffset, readerMode } = info

      options.url = url

      if (position) {
        const [x, y] = position
        options.x = x
        options.y = y
      }

      if (size) {
        const [width, height] = size
        options.width = width
        options.height = height
      }

      const window = this.open(options)

      if (scrollOffset || readerMode) {
        window.web.once('dom-ready', async () => {
          if (readerMode) {
            // Reader mode replaces the document, so it has to run before
            // restoring the scroll offset (which was saved for the reader view)
            try {
              await this.restoreReaderMode(window)
            } catch (e) {
              console.error('Could not restore reader mode', e.stack)
            }
          }
          if (!scrollOffset) return
          if (!readerMode) {
            // Wait a bit the JS to settle down
            const scrollCode = `setTimeout(()=>window.scrollTo(0, ${scrollOffset}), 100)`
            await window.web.executeJavaScript(scrollCode).catch(() => {})
            return
          }
          // On big pages the reader conversion (parsing + document.write)
          // takes a while and wipes any scroll applied before it finishes,
          // so wait for renderPage to complete (it sets the marker) first
          const deadline = Date.now() + 10000
          const waitForReader = async () => {
            const done = await window.web.executeJavaScript('!!window.AGREGORE_IN_READER_MODE').catch(() => true)
            if (done || Date.now() > deadline) {
              const scrollCode = `setTimeout(()=>window.scrollTo(0, ${scrollOffset}), 100)`
              await window.web.executeJavaScript(scrollCode).catch(() => {})
              return
            }
            setTimeout(waitForReader, 100)
          }
          waitForReader()
        })
      }

      return window
    })
  }

  /**
   * @returns {Promise<SavedWindowOptions[]>}
   */
  async loadSaved () {
    try {
      const infos = await fs.readJson(this.persistTo)
      return infos
    } catch (e) {
      console.error('Error loading saved windows', e.stack)
      return []
    }
  }

  close () {
    this.clearSaver()
    for (const window of this.all) {
      window.window.close()
    }
  }

  restartSaver () {
    this.clearSaver()
    this.startSaver()
  }

  startSaver () {
    this.saverTimer = setTimeout(() => {
      this.saveOpened()
    }, this.saverInterval)
  }

  clearSaver () {
    if (this.saverTimer) {
      clearInterval(this.saverTimer)
    }
  }
}

export class Window extends EventEmitter {
  /** @type {AsyncIterator<object>?} */
  #searchIterator = null

  /**
   *
   * @param {WindowOptions} options
   */
  constructor ({
    config,
    url = config.defaultPage,
    popup = false,
    rawFrame = false || popup,
    autoResize = false || popup,
    noNav = false,
    noFocus = false,
    onSearch,
    listActions,
    view,
    autoHideMenuBar = config.autoHideMenuBar || popup,
    searchProvider = config.searchProvider,
    BrowserWindow = ElectronBrowserWindow,
    BrowserView = ElectronBrowserView,
    ...opts
  }) {
    super()

    this.onSearch = onSearch
    this.listActions = listActions
    this.rawFrame = rawFrame

    this.window = new BrowserWindow({
      autoHideMenuBar,
      webPreferences: {
        // partition: 'persist:web-content',
        defaultEncoding: 'utf-8',
        nodeIntegration: true,
        webviewTag: false,
        contextIsolation: false
      },
      // @ts-ignore
      vibrancy: 'dark',
      backgroundMaterial: 'mica',
      // transparent: true,
      // Auto-resizing windows (extension popups) are sized by their content,
      // so keep them hidden until the page is ready to avoid a flash at the
      // wrong size. Regular windows must be created visible — see the note
      // below about Electron's Wayland backend.
      show: !autoResize,
      icon: LOGO_FILE,
      ...opts
    })
    this.view = view || new BrowserView({
      webPreferences: {
        partition: 'persist:web-content',
        defaultEncoding: 'utf-8',
        nodeIntegration: false,
        nodeIntegrationInSubFrames: true,
        sandbox: true,
        webviewTag: false,
        contextIsolation: true,
        enableBlinkFeatures: BLINK_FLAGS,
        enablePreferredSizeMode: autoResize
      }
    })

    this.window.setVibrancy('fullscreen-ui')
    this.window.setBackgroundColor('#00000000')
    this.window.setBackgroundMaterial('mica')

    this.window.setBrowserView(this.view)

    this.web.on('did-start-navigation', (event, url, isInPlace, isMainFrame) => {
      this.emitNavigate(url, isMainFrame)
    })
    this.web.on('did-navigate', (event, url) => {
      this.emitNavigate(url, true)
    })
    this.web.on('did-navigate-in-page', (event, url, isMainFrame) => {
      this.emitNavigate(url, isMainFrame)
    })

    if (autoResize) {
      this.web.once('dom-ready', () => this.window.show())
      let reloaded = false
      this.web.on('preferred-size-changed', (event, preferredSize) => {
        const { width, height } = preferredSize
        if (IS_DEBUG) console.log('Preferred size', this.id, preferredSize)
        this.window.setSize(width, height, false)
        this.view.setBounds({
          x: 0,
          y: 0,
          width,
          height
        })

        if (!reloaded) {
          reloaded = true
          this.web.invalidate()
        }
      })
    }

    if (popup) {
      this.web.focus()
      this.window.once('blur', () => {
        if (this.web.isFocused() || this.webContents.isFocused()) return
        if (this.web.isDevToolsOpened() || this.webContents.isDevToolsOpened()) return
        this.window.close()
      })
    }

    // Send to UI
    this.web.on('page-title-updated', (event, title) => {
      this.send('page-title-updated', title)
    })
    this.window.on('enter-html-full-screen', () => {
      this.send('enter-html-full-screen')
    })
    this.window.on('leave-html-full-screen', () => {
      this.send('leave-html-full-screen')
    })
    this.web.on('update-target-url', (event, url) => {
      this.send('update-target-url', url)
    })
    this.window.on('enter-full-screen', () => {
      this.send('enter-full-screen')
    })
    this.window.on('leave-full-screen', () => {
      this.send('leave-full-screen')
    })

    this.web.on('dom-ready', async () => {
      if (this.web.getURL().startsWith('agregore://settings')) {
        this.web.executeJavaScript(`window.onSettings(${JSON.stringify(config)})`)
      }
      const shouldInject = await this.web.executeJavaScript(`(${SHOULD_INJECT_CSS.toString()})()`, true)
        .catch(() => 0) // If we error out checking styles, try it anyway
      if (shouldInject === 1) {
        const style = await getDefaultStylesheet(this.web)
        await this.web.insertCSS(style, {
          cssOrigin: 'user'
        })
      } else if (shouldInject === -1) {
        await this.web.insertCSS(BACKGROUND_WHITE, {
          cssOrigin: 'user'
        })
      }
    })

    // Windows are created visible (no `show: false` + deferred show())
    // because Electron's Wayland backend (regression since 37.9,
    // electron#48859) never commits/maps surfaces for windows that are
    // created hidden and shown later. This may flash the empty frame
    // briefly on load.
    this.window.on('close', () => {
      // @ts-ignore It exists! Fixed a memory leak.
      this.web.destroy()
      this.emit('close')
    })

    const toLoad = new URL(MAIN_PAGE, 'file:')

    if (url) toLoad.searchParams.set('url', url)
    if (rawFrame) toLoad.searchParams.set('rawFrame', 'true')
    if (noNav) toLoad.searchParams.set('noNav', 'true')
    if (noFocus) toLoad.searchParams.set('noFocus', 'true')
    if (searchProvider) toLoad.searchParams.set('searchProvider', searchProvider)

    this.toLoad = toLoad.href
  }

  load () {
    return this.window.loadURL(this.toLoad)
  }

  /**
   * Notify the window it has navigated
   * @param {string} url
   * @param {boolean} isMainFrame
   * @returns
   */
  emitNavigate (url, isMainFrame) {
    if (!isMainFrame) return
    if (IS_DEBUG) console.log('Navigating', url)
    const canGoBack = this.web.navigationHistory.canGoBack()
    const canGoForward = this.web.navigationHistory.canGoForward()

    this.send('navigating', url)
    this.send('history-buttons-change', { canGoBack, canGoForward })
  }

  async goBack () {
    return this.web.goBack()
  }

  async goForward () {
    return this.web.goForward()
  }

  async reload () {
    return this.web.reload()
  }

  async focus () {
    return this.web.focus()
  }

  /**
   * @param {string} url
   */
  async loadURL (url) {
    return this.web.loadURL(url)
  }

  async getURL () {
    return this.web.getURL()
  }

  /**
   * @param {string} value
   * @param {import('electron').FindInPageOptions} opts
   * @returns
   */
  async findInPage (value, opts) {
    return this.web.findInPage(value, opts)
  }

  async stopFindInPage () {
    return this.web.stopFindInPage('clearSelection')
  }

  /**
   * @param {string} query
   * @param {number} [maxResults]
   */
  async searchHistoryStart (query, maxResults) {
    if (!this.onSearch) throw new Error('No Search Configured')
    this.#searchIterator = this.onSearch(query, maxResults)
  }

  async searchHistoryNext () {
    if (!this.#searchIterator) return { done: true, value: null }
    try {
      const { done, value } = await this.#searchIterator.next()
      if (done) this.#searchIterator = null
      return { done, value }
    } catch (e) {
      console.error('Error getting next history item')
      throw e
    }
  }

  /**
   *
   * @param {Electron.Rectangle} rect
   * @returns
   */
  async setBounds (rect) {
    // Fix non-integer heights causing draw break.
    // TODO: This should be fixed wherever rect is sent from, not sure where that is.
    Object.keys(rect).forEach(key => {
      // @ts-ignore Don't worry about it
      rect[key] = Math.floor(rect[key])
    })

    return this.view.setBounds(rect)
  }

  async listExtensionActions () {
    if (!this.listActions) return []
    const actions = await this.listActions(this)
    return actions.map(({
      title,
      extensionId: id,
      icon,
      badge,
      badgeColor,
      badgeBackground
    }) => {
      return {
        title,
        id,
        icon,
        badge: {
          text: badge,
          color: badgeColor,
          background: badgeBackground
        }
      }
    })
  }

  /**
   * @param {string} actionId
   */
  async clickExtensionAction (actionId) {
    await this.focus()
    if (!this.listActions) return
    for (const { extensionId, onClick } of await this.listActions(this)) {
      if (actionId !== extensionId) continue
      if (!onClick) continue
      await onClick(this.web.id)
    }
  }

  /**
   * Send RPC message to window
   * @param {string} name Event to send to the window
   * @param  {...any} args Arguments for event
   */
  send (name, ...args) {
    this.emit(name, ...args)
    if (IS_DEBUG) console.log('->', this.id, name, '(', args, ')')
    this.window.webContents.send(`agregore-window-${name}`, ...args)
  }

  get web () {
    return this.view.webContents
  }

  get webContents () {
    return this.window.webContents
  }

  get id () {
    return this.window.webContents.id
  }

  /**
   * @param {string} searchProvider
   */
  updateSearchProvider (searchProvider) {
    this.send('update-search-provider', searchProvider)
  }
}

/**
 * @param {import('electron').WebContents} webContents
 * @returns
 */
async function getDefaultStylesheet (webContents) {
  const [r1, r2] = await Promise.all([
    webContents.session.fetch('agregore://theme/vars.css'),
    webContents.session.fetch('agregore://theme/style.css')
  ])

  const [vars, style] = await Promise.all([
    r1.text(),
    r2.text()
  ])
  return vars + style
}
