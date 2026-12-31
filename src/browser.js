import ReadyResource from 'ready-resource'
import { app as electronApp, BrowserWindow as electronBrowserWindow, session as electronSession, Menu as electronMenu, Tray as electronTray, dialog as electronDialog, ipcMain as electronIpcMain, nativeTheme as electronNativeTheme } from 'electron'
import path, { sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'

import * as realProtocols from './protocols/index.js'
import { createActions } from './actions.js'
import { registerMenu } from './menu.js'
import { attachContextMenus } from './context-menus.js'
import { WindowManager as RealWindowManager } from './window.js'
import { createExtensions as realCreateExtensions } from './extensions/index.js'
import * as realHistory from './history.js'
import { LLM } from './llm.js'
import { Config } from './config.js'
import { version } from './version.js'
import { LocalSiteTracker, registerSiteTrackerRPC, addPreloads as addSiteTrackerPreloads } from './localsites.js'
import { isPine64 } from './platform.js'

/**
 * @typedef {import('./types.js').ElectronApp} ElectronApp
 * @typedef {import('./types.js').ElectronBrowserWindow} ElectronBrowserWindow
 * @typedef {import('./types.js').ElectronSession} ElectronSession
 * @typedef {import('./types.js').ElectronMenu} ElectronMenu
 * @typedef {import('./types.js').ElectronTray} ElectronTray
 * @typedef {import('./types.js').ElectronDialog} ElectronDialog
 * @typedef {import('./window.js').WindowManager} WindowManager
 * @typedef {import('./window.js').Window} Window
 * @typedef {import('./extensions/index.js').Extensions} Extensions
 */

const IS_DEBUG = process.env.NODE_ENV === 'debug'

const __dirname = fileURLToPath(new URL('./', import.meta.url))

const WEB_PARTITION = 'persist:web-content'
const LOGO_FILE = path.join(__dirname, './../build/icon-small.png')

// Wait for two minutes of use before registering handlers
const REGISTRATION_DELAY = 2 * 60 * 1000

/**
 * Orchestrate the whole app lifecycle on top of `ready-resource`.
 *
 * `ready()` maps to Electron's "app is ready" wiring; `close()` maps to the
 * `before-quit` cleanup. Every Electron binding and collaborator is injected
 * (defaulting to the real implementation) so tests can drive the lifecycle
 * with mocks.
 */
export class Browser extends ReadyResource {
  /**
   * @param {object} [deps]
   * @param {ElectronApp} [deps.app]
   * @param {ElectronBrowserWindow} [deps.BrowserWindow]
   * @param {ElectronSession} [deps.session]
   * @param {ElectronMenu} [deps.Menu]
   * @param {ElectronTray} [deps.Tray]
   * @param {ElectronDialog} [deps.dialog]
   * @param {import('electron').IpcMain} [deps.ipcMain]
   * @param {import('electron').NativeTheme} [deps.nativeTheme]
   * @param {new (opts: import('./window.js').WindoManagerOptions) => WindowManager} [deps.WindowManager]
   * @param {(opts: import('./extensions/index.js').ExtensionsOptions) => Extensions} [deps.createExtensions]
   * @param {typeof import('./protocols/index.js')} [deps.protocols]
   * @param {typeof import('./history.js')} [deps.history]
   * @param {import('./llm.js').LLM} [deps.llm]
   * @param {import('./config.js').Config} [deps.config]
   * @param {(storageLocation: string) => import('./localsites.js').LocalSiteTracker} [deps.createTracker]
   * @param {(argv: string[], cwd: string) => string[]} [deps.urlsFromArgs]
   */
  constructor ({
    app = electronApp,
    BrowserWindow = electronBrowserWindow,
    session = electronSession,
    Menu = electronMenu,
    Tray = electronTray,
    dialog = electronDialog,
    ipcMain = electronIpcMain,
    nativeTheme = electronNativeTheme,
    WindowManager = RealWindowManager,
    createExtensions = realCreateExtensions,
    protocols = realProtocols,
    history = realHistory,
    llm,
    config,
    createTracker = /** @type {(storageLocation: string) => import('./localsites.js').LocalSiteTracker} */ (storageLocation) => new LocalSiteTracker(storageLocation),
    urlsFromArgs = defaultUrlsFromArgs
  } = {}) {
    super()

    this.#app = app
    this.#BrowserWindow = BrowserWindow
    this.#session = session
    this.#Menu = Menu
    this.#Tray = Tray
    this.#dialog = dialog
    this.#WindowManager = WindowManager
    this.#createExtensions = createExtensions
    this.#protocols = protocols
    this.#history = history
    // Build the config + llm (or use injected instances). Both share the same
    // live config value so mutations propagate across the whole app.
    this.#config = config ?? new Config({ app, ipcMain, nativeTheme })
    this.#llm = llm ?? new LLM({ config: this.#config.data, ipcMain, dialog })
    this.#urlsFromArgs = urlsFromArgs

    /** @type {WindowManager | null} */
    this.#windowManager = null
    /** @type {Extensions | null} */
    this.#extensions = null
    this.#tracker = createTracker(path.join(app.getPath('userData'), 'local_sites'))

    this.#configureApp()
    this.#bindAppEvents()
    // Register the side-effect handlers that previously ran at import time.
    this.#config.init()
    this.#llm.init()
    registerSiteTrackerRPC(this.#tracker, ipcMain)
    this.#init()
  }

  /** @type {ElectronApp} */ #app
  /** @type {ElectronBrowserWindow} */ #BrowserWindow
  /** @type {ElectronSession} */ #session
  /** @type {ElectronMenu} */ #Menu
  /** @type {ElectronTray} */ #Tray
  /** @type {ElectronDialog} */ #dialog
  /** @type {new (opts: import('./window.js').WindoManagerOptions) => WindowManager} */ #WindowManager
  /** @type {(opts: import('./extensions/index.js').ExtensionsOptions) => Extensions} */ #createExtensions
  /** @type {typeof import('./protocols/index.js')} */ #protocols
  /** @type {typeof import('./history.js')} */ #history
  /** @type {import('./llm.js').LLM} */ #llm
  /** @type {import('./config.js').Config} */ #config
  /** @type {(argv: string[], cwd: string) => string[]} */ #urlsFromArgs
  /** @type {WindowManager | null} */ #windowManager
  /** @type {Extensions | null} */ #extensions
  /** @type {import('./localsites.js').LocalSiteTracker} */ #tracker
  /** @type {ReturnType<typeof setTimeout> | null} */ #settleTimer = null
  /** @type {(() => void) | null} */ #settleResolve = null

  /**
   * Command-line switches, devtools hook and process-level handlers.
   * Must run before the app is ready.
   */
  #configureApp () {
    if (IS_DEBUG) {
      this.#app.on('web-contents-created', (event, webContents) => {
        webContents.openDevTools()
      })
    }

    if (!IS_DEBUG) {
      // We shouldn't freeze the process when there's an error. Just ignore it.
      process.on('uncaughtException', function (error) {
        console.error(error)
      })
    }

    process.on('SIGINT', () => this.#app.quit())

    // Enable text to speech. Requires espeak on Linux
    this.#app.commandLine.appendSwitch('enable-speech-dispatcher')

    // Smooth scrolling
    this.#app.commandLine.appendSwitch('enable-smooth-scrolling')

    // Enable webgpu
    this.#app.commandLine.appendSwitch('enable-unsafe-webgpu')

    if (os.platform() === 'linux') {
      this.#app.commandLine.appendSwitch('ozone-platform', 'wayland')
      if (os.arch() === 'arm64' && this.#shouldUseGpuWorkarounds()) {
        // Workarounds tuned for Pine64's Mali GPUs (PinePhone). On boards
        // where the Vulkan stack is broken (e.g. Mali CSF + panfrost) these
        // flags can kill the GPU process, so gate them behind the
        // `gpuWorkarounds` config (see docs/GPU-Acceleration.md).
        // Try to use the GPU for video decode on Pinephone
        this.#app.commandLine.appendSwitch('enable-accelerated-video-decode')
        this.#app.commandLine.appendSwitch('ignore-gpu-blacklist')
        this.#app.commandLine.appendSwitch('enable-zero-copy')
        this.#app.commandLine.appendSwitch('enable-features', 'Vulkan,VulkanFromANGLE,DefaultANGLEVulkan,WaylandWindowDecorationsh')
        this.#app.commandLine.appendSwitch('use-vulkan')
      }
    }

    // Experimental web platform features, such as the FileSystem API
    this.#app.commandLine.appendSwitch('enable-experimental-web-platform-features')
  }

  /**
   * Resolve the `gpuWorkarounds` config: 'auto' enables the ARM64 Mali
   * workaround switches only on Pine64 boards (device-tree detection).
   *
   * @returns {boolean}
   */
  #shouldUseGpuWorkarounds () {
    const setting = this.#config.data.gpuWorkarounds
    if (typeof setting === 'boolean') return setting
    return isPine64()
  }

  /** App lifecycle event handlers that are wired up eagerly. */
  #bindAppEvents () {
    this.#app.on('activate', () => {
      // On macOS it's common to re-create a window in the app when the
      // dock icon is clicked and there are no other windows open.
      if (this.#BrowserWindow.getAllWindows().length === 0) {
        this.#windowManager?.open()
      }
    })

    this.#app.on('before-quit', async (e) => {
      e.preventDefault()
      // Fallback to quit if quitting takes too long
      setTimeout(() => this.#app.exit(0), 20000)
      // The "wait for windows to settle" delay in #onReady blocks
      // ready-resource's close() (it awaits _open before _close), which would
      // stall quit for up to two minutes. Cancel it as soon as quit starts.
      this.#cancelSettle()
      try {
        await this.close()
      } finally {
        this.#app.exit(0)
      }
    })

    this.#app.on('window-all-closed', () => {})
  }

  /**
   * Single-instance lock + WindowManager creation + second-instance handling.
   * Mirrors the original module-load `init()`.
   */
  #init () {
    const gotTheLock = this.#app.requestSingleInstanceLock()

    if (!gotTheLock) {
      this.#app.quit()
      return
    }

    this.#windowManager = new this.#WindowManager({
      config: this.#config.data,
      onSearch: (...args) => this.#history.search(...args),
      listActions: async (...args) => this.#extensions ? this.#extensions.listActions(...args) : [],
      // Enable reader mode via the agregore-renderer extension's background
      // page, which exposes `window.injectIntoTab(tabId)` globally
      restoreReaderMode: async (window) => {
        if (!this.#extensions) return
        const bgPage = await this.#extensions.getBackgroundPageByFolderName('agregore-renderer')
        if (!bgPage) throw new Error('Agregore Renderer extension background page not found')
        await bgPage.executeJavaScript(`window.injectIntoTab(${window.web.id})`)
      }
    })

    this.#app.on('second-instance', (event, argv, workingDirectory) => {
      console.log('Got signal from second instance', [...argv])
      const urls = this.#urlsFromArgs(argv.slice(1), workingDirectory)
      urls.map((url) => this.#windowManager?.open({ url }))
    })

    this.#windowManager.on('open', /** @param {import('./window.js').Window} window */ window => {
      this.#attachContextMenus(window)
      if (!window.rawFrame) {
        // `fromBrowserView` resolves the window hosting this view. In the
        // current architecture every window owns its own view, so this used
        // to attach a self-referential focus handler: window focus -> view
        // focus -> frame blur -> refocus, a livelock on Electron 45. Only
        // keep the handler when the view is hosted by a different window.
        const owner = this.#BrowserWindow.fromBrowserView(window.view)
        if (owner && owner !== window.window) {
          owner.on('focus', () => {
            window.web.focus()
          })
        }
      }

      window.web.setWindowOpenHandler(({ url, features, disposition }) => {
        console.log('New window', url, disposition)
        if ((disposition === 'foreground-tab') || (disposition === 'background-tab')) {
          this.#createWindow(url)

          return { action: 'deny' }
        } else {
          // TODO: Should we override more options here?
          return { action: 'allow' }
        }
      })

      window.web.on('did-create-window', (window) => {
        this.#attachContextMenus(window)
      })
    })
  }

  /**
   * @param {import('./context-menus.js').ContextMenuTarget} window
   */
  #attachContextMenus (window) {
    attachContextMenus({ window, createWindow: this.#createWindowBound(), extensions: this.#extensions })
  }

  /**
   * ready-resource hook: run once the app is ready.
   */
  async _open () {
    await this.#app.whenReady()
    await this.#onReady()
  }

  /**
   * ready-resource hook: `before-quit` cleanup.
   */
  async _close () {
    await this.#windowManager?.saveOpened()
    await this.#windowManager?.close()
    await this.#protocols.close()
    await this.#tracker.close()
  }

  /**
   * Cancel the deferred default-protocol-handler registration ("windows to
   * settle" delay) so a quit request doesn't block on it.
   */
  #cancelSettle () {
    if (this.#settleTimer) {
      clearTimeout(this.#settleTimer)
      this.#settleTimer = null
    }
    const resolve = this.#settleResolve
    this.#settleResolve = null
    resolve?.()
  }

  /** The big "app is ready" wiring, lifted from the original `onready()`. */
  async #onReady () {
    console.log('Building tray and context menu')
    const appIcon = new this.#Tray(LOGO_FILE)
    const contextMenu = this.#Menu.buildFromTemplate([
      { label: 'New Window', click: () => this.#createWindow() },
      {
        label: 'Quit',
        role: 'quit'
      }
    ])
    // Call this again for Linux because we modified the context menu
    appIcon.setContextMenu(contextMenu)
    appIcon.on('click', () => {
      this.#createWindow()
    })

    const webSession = this.#session.fromPartition(WEB_PARTITION)

    this.#llm.addPreloads(webSession)
    this.#llm.addServiceWorkerIPC(webSession)
    this.#config.addPreloads(webSession)
    addSiteTrackerPreloads(webSession)

    this.#llm.setCreateWindow(this.#createWindowBound())

    const electronSection = /Electron.+ /i
    const existingAgent = webSession.getUserAgent()
    const newAgent = existingAgent.replace(electronSection, `AgregoreDesktop/${version} `)

    webSession.setUserAgent(newAgent)
    this.#session.defaultSession.setUserAgent(newAgent)

    const actions = createActions({
      createWindow: this.#createWindowBound(),
      config: this.#config.data
    })

    console.log('Setting up protocol handlers')

    await this.#protocols.setupProtocols(webSession, this.#tracker, this.#config.data)

    console.log('Registering context menu')

    await registerMenu(actions)

    /**
     * @param {number?} tabId
     */
    const updateBrowserActions = (tabId) => {
      this.#windowManager?.reloadBrowserActions(tabId)
    }

    console.log('Initializing extensions')

    this.#extensions = this.#createExtensions({ config: this.#config.data, session: webSession, createWindow: this.#createWindowBound(), updateBrowserActions })

    console.log('Extracting internal extensions')

    // Extract any internal extensions if there are updates
    await this.#extensions.extractInternal()

    console.log('Registering extensions from disk')

    // Register all extensions in the extensions folder from disk
    await this.#extensions.registerAll()

    const historyExtension = await this.#extensions.byName('agregore-history')

    if (historyExtension) {
      // TODO: Better error handling when the extension doesn't exist?
      this.#history.setGetBackgroundPage(() => {
        if (!this.#extensions) throw new Error('Extensions not initialized')
        return this.#extensions.getBackgroundPageByName('agregore-history')
      })

      this.#history.setViewPage(
        new URL(
          historyExtension.manifest.options_page,
          historyExtension.url
        ).href
      )
    } else {
      this.#dialog.showMessageBox({
        message: 'History Extension could not be found. Search will be disabled.'
      })
    }

    this.#config.setOnChange((configMap) => {
      /** @type {{[key: string]: string}} */
      const themeVars = {}
      let hadThemeVars = false
      for (const key of Object.keys(configMap)) {
        if (key.startsWith('theme.')) {
          hadThemeVars = true
          themeVars[key.slice('theme.'.length)] = configMap[key]
        }
      }
      if (hadThemeVars) this.#windowManager?.updateThemeVars(themeVars)

      if (configMap.searchProvider !== undefined) {
        this.#windowManager?.updateSearchProvider(configMap.searchProvider)
      }
    })

    console.log('Opening saved windows')

    const opened = (await this.#windowManager?.openSaved()) ?? []

    const urls = this.#urlsFromArgs(process.argv.slice(1), process.cwd())
    if (urls.length) {
      for (const url of urls) {
        this.#windowManager?.open({ url })
      }
    } else if (!opened.length) this.#windowManager?.open()

    console.log('Waiting for windows to settle')

    await new Promise((resolve) => {
      const settle = () => resolve(undefined)
      this.#settleResolve = settle
      this.#settleTimer = setTimeout(() => {
        this.#settleTimer = null
        this.#settleResolve = null
        settle()
      }, REGISTRATION_DELAY)
    })

    this.#protocols.setAsDefaultProtocolClient()

    console.log('Initialization done')
  }

  /**
   * @param {string} [url]
   * @param {import('./window.js').OpenWindowOptions} [options]
   */
  #createWindow (url, options = {}) {
    console.log('createWindow', url, options)
    if (!this.#windowManager) throw new Error('Window manager is not yet initialized')
    return this.#windowManager.open({ url, ...options })
  }

  #createWindowBound () {
    /** @type {import('./window.js').CreateWindowFN} */
    return (url, options) => this.#createWindow(url, options)
  }
}

/**
 * @param {string[]} argv
 * @param {string} workingDir
 * @returns {string[]}
 */
export function defaultUrlsFromArgs (argv, workingDir) {
  const rootURL = new URL(workingDir + sep, 'file://')
  return argv
    .filter((arg) => arg.includes('/'))
    .map((arg) => (arg.includes('://') ? arg : (new URL(arg, rootURL)).href))
}
