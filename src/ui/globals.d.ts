/**
 * Globals shared between the UI scripts in this folder. They are loaded as
 * classic (non-module) scripts, so they communicate through `window`.
 */

/**
 * The renderer-side handle on the current window, implemented in
 * `current-window.js` on top of the `agregore-window-*` IPC channel.
 */
interface CurrentWindow {
  goBack (): Promise<unknown>
  goForward (): Promise<unknown>
  reload (): Promise<unknown>
  focus (): Promise<unknown>
  loadURL (url: string): Promise<unknown>
  getURL (): Promise<string>
  findInPage (value: string, opts: import('electron').FindInPageOptions): Promise<unknown>
  stopFindInPage (): Promise<unknown>
  setBounds (rect: Electron.Rectangle): Promise<unknown>
  searchHistory (query: string, limit?: number): AsyncGenerator<unknown>
  listExtensionActions (): Promise<Array<{ title: string, id: string, icon: string, badge: { text?: string, color?: string, background?: string } }>>
  clickExtensionAction (id: string): Promise<unknown>
  on (event: string, listener: (...args: any[]) => void): unknown
}

interface Window {
  /** Assigned in `current-window.js`. */
  getCurrentWindow: () => CurrentWindow
  /** Assigned in `script.js`; read by `omni-box.js`. */
  searchProvider: string
  /**
   * Assigned in `script.js`. Read by `omni-box.js` to decide whether to focus
   * the input on first load.
   */
  DEFAULT_PAGE?: string
}