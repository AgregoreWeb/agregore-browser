/**
 * Narrowed Electron type surface used across the app.
 *
 * We only `Pick` the members of each Electron binding that the code actually
 * touches, so the injected dependency can be a small mock. Note that several
 * Electron bindings are used through their *static* members (`session`,
 * `BrowserWindow`, `Menu`, `webContents`), so those `Pick`s are taken from
 * `typeof X` rather than the instance type.
 *
 * @typedef {Pick<import('electron').App,
 *   'whenReady'|'on'|'once'|'removeListener'|'requestSingleInstanceLock'
 *   |'quit'|'exit'|'getPath'|'name'|'setAsDefaultProtocolClient'>
 *   & { commandLine: Pick<import('electron').App['commandLine'], 'appendSwitch'> }}
 *   ElectronApp
 */

/**
 * @typedef {Pick<import('electron').IpcMain, 'handle'>}
 *   ElectronIpcMain
 */

/**
 * @typedef {Pick<import('electron').NativeTheme, 'themeSource'|'on'|'shouldUseDarkColors'>}
 *   ElectronNativeTheme
 */

/**
 * @typedef {Pick<import('electron').Dialog, 'showMessageBox'>}
 *   ElectronDialog
 */

/**
 * @typedef {Pick<import('electron').Shell, 'openExternal'|'openPath'>}
 *   ElectronShell
 */

/**
 * @typedef {Pick<typeof import('electron').WebContents, 'getFocusedWebContents'>}
 *   ElectronWebContents
 */

/**
 * `BrowserWindow` is only used through its static members here.
 * @typedef {Pick<typeof import('electron').BrowserWindow, 'fromBrowserView'|'getAllWindows'>}
 *   ElectronBrowserWindow
 */

/**
 * `session` is the `Session` class; `fromPartition` / `defaultSession` are static.
 * @typedef {Pick<typeof import('electron').Session, 'fromPartition'|'defaultSession'>}
 *   ElectronSession
 */

/**
 * `Menu` is only used through its static members here.
 * @typedef {Pick<typeof import('electron').Menu, 'buildFromTemplate'|'setApplicationMenu'>}
 *   ElectronMenu
 */

/**
 * `Tray` is constructed, so this is the constructor type.
 * @typedef {new (iconPath: string | import('electron').NativeImage, guid?: string) =>
 *   Pick<import('electron').Tray, 'setContextMenu'|'on'>}
 *   ElectronTray
 */
