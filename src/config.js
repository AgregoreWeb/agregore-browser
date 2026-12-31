import { app as ElectronApp, ipcMain as ElectronIpcMain, nativeTheme as ElectronNativeTheme } from 'electron'
import RC from 'rc'

import os from 'node:os'
import path from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
const { join } = path

/**
 * @typedef {object} LLMConfig
 * @property {boolean} enabled
 * @property {string} baseURL
 * @property {string} apiKey
 * @property {string} model
 */

/**
 * @typedef {Record<string, string | undefined>} Accelerators
 */

/**
 * @typedef {object} ExtensionsConfig
 * @property {string} dir
 * @property {string[]} remote
 */

/**
 * @typedef {Record<string, string> & { themeSource: string }} ThemeConfig
 */

/**
 * @typedef {object} HyperOptions
 * @property {string} [storage]
 */

/**
 * @typedef {object} BTOptions
 * @property {string} [folder]
 */

/**
 * @typedef {object} DIDOptions
 * @property {string} [plcDirectory]
 */

/**
 * The full shape of the browser configuration. This is the value that is
 * injected into constructors / factories instead of importing it.
 *
 * The index signature is intentional: the config is built by `rc`, which
 * merges arbitrary user overrides on top of the defaults, and several call
 * sites read/write dot-paths dynamically (`configMap['theme.background']`).
 *
 * @typedef {object & { [key: string]: any }} ConfigData
 * @property {LLMConfig} llm
 * @property {Accelerators} accelerators
 * @property {ExtensionsConfig} extensions
 * @property {ThemeConfig} theme
 * @property {string} defaultPage
 * @property {boolean} autoHideMenuBar
 * @property {string} searchProvider
 * @property {'auto' | boolean} gpuWorkarounds
 * @property {HyperOptions} hyperOptions
 * @property {object} [hyperHttpOptions]
 * @property {BTOptions} btOptions
 * @property {DIDOptions} didOptions
 */

const __dirname = fileURLToPath(new URL('./', import.meta.url))

const isWindows = process.platform === 'win32'
const isMac = process.platform === 'darwin'

const DEFAULT_PAGE = 'agregore://welcome'
const DEFAULT_SEARCH_PROVIDER = 'https://noai.duckduckgo.com/?ia=web&q=%s'

const DEFAULT_CONFIG_FILE_NAME = '.agregorerc'
export const MAIN_RC_FILE = join(os.homedir(), DEFAULT_CONFIG_FILE_NAME)

const DEFAULT_BORDER_RADIUS = '0.25em'
const DEFAULT_BORDER_COLOR = 'var(--ag-theme-secondary)'

/**
 * @typedef {object} ThemeValues
 * @property {string} background
 * @property {string} text
 * @property {string} page
 */

/**
 * Calculate the default theme values based on the current system theme and platform
 * @param {boolean} shouldUseDarkColors
 * @returns {ThemeValues}
 */
export function calculateDefaultTheme (shouldUseDarkColors) {
  let DEFAULT_BACKGROUND = 'var(--ag-color-black)'
  let DEFAULT_TEXT = 'var(--ag-color-white)'
  let DEFAULT_PAGE_THEME = 'var(--ag-color-black)'

  if (shouldUseDarkColors === false) {
    DEFAULT_BACKGROUND = 'var(--ag-color-white)'
    DEFAULT_TEXT = 'var(--ag-color-black)'
    DEFAULT_PAGE_THEME = 'var(--ag-color-white)'

    if (isMac) {
      DEFAULT_BACKGROUND = '#F5F5F7'
      DEFAULT_TEXT = '#1D1D1F'
    }
    if (isWindows) {
      DEFAULT_BACKGROUND = '#F3F3F3'
      DEFAULT_TEXT = '#1a1a1a'
    }
  } else {
    if (isMac) {
      DEFAULT_BACKGROUND = '#2C2C2E'
    }
    if (isWindows) {
      DEFAULT_BACKGROUND = '#202020'
    }
  }

  if (isMac || isWindows) {
    DEFAULT_PAGE_THEME = 'none'
  }

  return {
    background: DEFAULT_BACKGROUND,
    text: DEFAULT_TEXT,
    page: DEFAULT_PAGE_THEME
  }
}

/**
 * Owns the live, mutable configuration object and its side effects
 * (native-theme sync + settings IPC). The configuration *value* is exposed
 * via {@link Config.data} and injected into consumers rather than imported.
 */
export class Config {
  /** @type {ConfigData} */
  #data

  /** @type {import('./types.js').ElectronApp} */
  #app

  /** @type {import('./types.js').ElectronIpcMain} */
  #ipcMain

  /** @type {import('./types.js').ElectronNativeTheme} */
  #nativeTheme

  /** @type {(config: ConfigData) => void} */
  #onChange = () => undefined

  /** @type {boolean} */
  #initialized = false

  /**
   * @param {object} [deps]
   * @param {import('./types.js').ElectronApp} [deps.app]
   * @param {import('./types.js').ElectronIpcMain} [deps.ipcMain]
   * @param {import('./types.js').ElectronNativeTheme} [deps.nativeTheme]
   */
  constructor ({
    app = ElectronApp,
    ipcMain = ElectronIpcMain,
    nativeTheme = ElectronNativeTheme
  } = {}) {
    this.#app = app
    this.#ipcMain = ipcMain
    this.#nativeTheme = nativeTheme
    this.#data = this.#createData()
  }

  /**
   * The live, mutable configuration object. Share this same reference with
   * consumers so mutations (theme changes, llm disabling, settings saves)
   * propagate everywhere.
   * @returns {ConfigData}
   */
  get data () {
    return this.#data
  }

  /**
   * Register the side-effect handlers that previously ran at import time:
   * the native-theme update listener and the settings IPC handlers.
   */
  init () {
    if (this.#initialized) return
    this.#initialized = true

    // Apply the themeSource from config on startup
    if (this.#data.theme.themeSource) {
      // @ts-ignore It's okay we can let it error if its wrong
      this.#nativeTheme.themeSource = this.#data.theme.themeSource
    }

    // Listen for system theme changes when themeSource is 'system'
    this.#nativeTheme.on('updated', () => {
      console.log('native theme updated')
      this.#applyDefaultThemeIfNeeded()
    })

    this.#ipcMain.handle('settings-save', async (event, configMap) => {
      await this.save(configMap)
    })

    this.#ipcMain.handle('settings-get', async () => {
      return this.#data
    })
  }

  /**
   * @param {import('electron').Session} session
   */
  addPreloads (session) {
    session.registerPreloadScript({
      type: 'frame',
      id: 'agregore-config',
      filePath: path.join(__dirname, 'settings-preload.js')
    })
  }

  /**
   * @param {ConfigData} configMap
   */
  async save (configMap) {
    const currentRC = await getRCData()
    let hasChanged = false
    for (const [key, value] of Object.entries(configMap)) {
      const existing = getFrom(key, this.#data)
      if (existing === undefined) continue
      if (value === existing) continue
      hasChanged = true
      setOn(key, this.#data, value)
      setOn(key, currentRC, value)
    }
    if (hasChanged) {
      await writeFile(MAIN_RC_FILE, JSON.stringify(currentRC, null, '\t'))
      this.#onChange(configMap)
    }
  }

  /**
   * @param {(config: ConfigData) => void} newOnChange
   */
  setOnChange (newOnChange) {
    this.#onChange = (configMap) => {
      // Apply themeSource to nativeTheme if it changed
      if (configMap.theme?.themeSource !== undefined) {
        // @ts-ignore themeSource is a string in config but a union on nativeTheme
        this.#nativeTheme.themeSource = configMap.theme.themeSource
      }
      newOnChange(configMap)
    }
  }

  /**
   * Load the rc file + defaults, computing platform/theme-dependent values.
   * @returns {ConfigData}
   */
  #createData () {
    const USER_DATA = this.#app.getPath('userData')
    const DEFAULT_EXTENSIONS_DIR = path.join(USER_DATA, 'extensions')
    const DEFAULT_HYPER_DIR = path.join(USER_DATA, 'hyper')
    const DEFAULT_BT_DIR = path.join(USER_DATA, 'bt')

    const defaultThemeValues = calculateDefaultTheme(this.#nativeTheme.shouldUseDarkColors)

    return RC('agregore', {
      llm: {
        enabled: true,

        baseURL: 'http://127.0.0.1:11434/v1/',
        // Uncomment this to use OpenAI instead
        // baseURL: 'https://api.openai.com/v1/'
        apiKey: 'ollama',
        model: 'qwen2.5-coder:3b'
      },
      accelerators: {
        OpenDevTools: 'CommandOrControl+Shift+I',
        NewWindow: 'CommandOrControl+N',
        Forward: 'CommandOrControl+]',
        Back: 'CommandOrControl+[',
        Up: undefined,
        FocusURLBar: 'CommandOrControl+L',
        FindInPage: 'CommandOrControl+F',
        Reload: 'CommandOrControl+R',
        HardReload: 'CommandOrControl+Shift+R',
        LearnMore: undefined,
        OpenExtensionsFolder: undefined,
        SetAsDefault: undefined,
        SetAsDefaultMagnet: undefined,
        OpenExtensionFolder: undefined,
        OpenDataFolder: undefined,
        DownloadPage: undefined,
        ViewHistory: undefined,
        ViewLocalSites: undefined,
        EditConfigFile: 'CommandOrControl+.',
        CreateBookmark: 'CommandOrControl+D'
      },

      extensions: {
        dir: DEFAULT_EXTENSIONS_DIR,
        // TODO: This will be for loading extensions from remote URLs
        remote: []
      },

      theme: {
        'font-family': 'system-ui',
        background: defaultThemeValues.background,
        text: defaultThemeValues.text,
        page: defaultThemeValues.page,
        primary: 'var(--ag-color-purple)',
        secondary: 'var(--ag-color-green)',
        indent: '16px',
        'max-width': '666px',
        'border-radius': DEFAULT_BORDER_RADIUS,
        'border-color': DEFAULT_BORDER_COLOR,
        themeSource: 'system'
      },

      defaultPage: DEFAULT_PAGE,
      autoHideMenuBar: false,
      searchProvider: DEFAULT_SEARCH_PROVIDER,

      // ARM64 Linux GPU workarounds (Vulkan/ANGLE flags that help some Mali
      // boards). 'auto' enables them only when the device tree identifies a
      // Pine64 board; set true/false to force on/off. See
      // docs/GPU-Acceleration.md.
      gpuWorkarounds: 'auto',

      // All options here: https://github.com/datproject/sdk/#const-hypercore-hyperdrive-resolvename-keypair-derivesecret-registerextension-close--await-sdkopts
      hyperOptions: {
        storage: DEFAULT_HYPER_DIR
      },

      // All options here: https://github.com/webtorrent/webtorrent/blob/master/docs/api.md
      btOptions: {
        folder: DEFAULT_BT_DIR
      },

      // DID resolution options (AT Protocol)
      didOptions: {
        plcDirectory: 'https://plc.directory'
      }
    })
  }

  /**
   * Check if the current theme is using the default values for the given shouldUseDarkColors
   * @param {boolean} shouldUseDarkColors
   * @returns {boolean}
   */
  #isUsingOldDefaultTheme (shouldUseDarkColors) {
    const defaultTheme = calculateDefaultTheme(shouldUseDarkColors)
    const currentTheme = this.#data.theme
    return (
      currentTheme.background === defaultTheme.background &&
      currentTheme.text === defaultTheme.text &&
      currentTheme.page === defaultTheme.page
    )
  }

  /**
   * Apply the default theme for the current system theme if using defaults
   */
  #applyDefaultThemeIfNeeded () {
    const { shouldUseDarkColors } = this.#nativeTheme
    const shouldChange = this.#isUsingOldDefaultTheme(!shouldUseDarkColors)
    console.log({ shouldChange, shouldUseDarkColors })
    if (shouldChange) {
      const newDefaultTheme = calculateDefaultTheme(shouldUseDarkColors)
      this.#data.theme.background = newDefaultTheme.background
      this.#data.theme.text = newDefaultTheme.text
      this.#data.theme.page = newDefaultTheme.page
      // Only the theme delta is emitted here; consumers read it defensively.
      this.#onChange(/** @type {ConfigData} */ ({
        theme: newDefaultTheme
      }))
    }
  }
}

/**
 * @returns {Promise<Record<string, any>>}
 */
async function getRCData () {
  try {
    const data = await readFile(MAIN_RC_FILE, 'utf8')
    return JSON.parse(data)
  } catch {
    return {}
  }
}

/**
 *
 * @param {string} path
 * @param {Record<string, any>} object
 * @param {any} value
 */
function setOn (path, object, value) {
  if (path.includes('.')) {
    const [key, subkey] = path.split('.')
    if (typeof object[key] !== 'object') {
      object[key] = {}
    }
    object[key][subkey] = value
  } else {
    object[path] = value
  }
}

// No support for more than one level
/**
 *
 * @param {string} path
 * @param {Record<string, any>} object
 * @returns
 */
function getFrom (path, object) {
  if (path.includes('.')) {
    const [key, subkey] = path.split('.')
    if (typeof object[key] !== 'object') return undefined
    return object[key][subkey]
  } else {
    return object[path]
  }
}
