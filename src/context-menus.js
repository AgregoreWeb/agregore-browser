import {
  Menu as ElectronMenu,
  MenuItem as ElectronMenuItem,
  clipboard as ElectronClipboard
} from 'electron'

/**
 * Anything we can pop a context menu over. Either one of our managed
 * `Window`s (with a browser view) or a raw Electron `BrowserWindow` (e.g. one
 * created via `did-create-window`).
 * @typedef {object} ContextMenuTarget
 * @property {import('electron').WebContents} webContents
 * @property {import('electron').WebContents} [web]
 * @property {import('electron').BaseWindow} [window]
 */

/**
 * Electron's `ContextMenuParams`, plus `inputFieldType`, which Electron
 * provides at runtime but doesn't include in its type declarations.
 * @typedef {import('electron').ContextMenuParams & { inputFieldType?: string }} ContextMenuParamsEx
 */

/**
 * @param {object} options
 * @param {ContextMenuTarget} options.window
 * @param {import('./window.js').CreateWindowFN} options.createWindow
 * @param {import('./extensions/index.js').Extensions | null} [options.extensions]
 * @param {typeof ElectronMenu} [options.Menu]
 * @param {typeof ElectronMenuItem} [options.MenuItem]
 * @param {typeof ElectronClipboard} [options.clipboard]
 */
export function attachContextMenus ({ window, createWindow, extensions, Menu = ElectronMenu, MenuItem = ElectronMenuItem, clipboard = ElectronClipboard }) {
  if (window.web) {
    window.webContents.on('context-menu', headerContextMenu)
    window.web.on('context-menu', pageContextMenu)
  } else {
    window.webContents.on('context-menu', rawWindowContextMenu)
  }

  /**
   * @param {import('electron').Event} event
   * @param {ContextMenuParamsEx} params
   */
  function rawWindowContextMenu (event, params) {
    showContextMenu([
      navigationGroup(window.web || window.webContents, params),
      historyBufferGroup(params),
      linkGroup(params),
      editGroup(params),
      developmentGroup(window.web || window.webContents, params)
    ])
  }

  /**
   * @param {import('electron').Event} event
   * @param {ContextMenuParamsEx} params
   */
  function headerContextMenu (event, params) {
    if (params.inputFieldType === 'plainText') {
      showContextMenu([
        historyBufferGroup(params, false),
        editGroup(params, true)
      ])
    }
    // TODO: Context menus for browser actions
  }

  /**
   * @param {import('electron').Event} event
   * @param {ContextMenuParamsEx} params
   */
  async function pageContextMenu (event, params) {
    // The extension group is resolved asynchronously, the others aren't.
    const extensionItems = await extensionGroup(event, params)

    showContextMenu([
      navigationGroup(window.web || window.webContents, params),
      historyBufferGroup(params),
      linkGroup(params),
      saveGroup(params),
      editGroup(params),
      developmentGroup(window.web || window.webContents, params),
      extensionItems
    ])
  }

  /**
   * @param {Array<import('electron').MenuItem[] | null>} groups
   */
  function showContextMenu (groups) {
    const menu = new Menu()
    groups
      .filter(group => group != null)
      .flatMap((group, index, array) => {
        if (index + 1 < array.length) {
          const separator = new MenuItem({ type: 'separator' })
          group.push(separator)
        }
        return group
      })
      .forEach(item => menu.append(item))
    menu.popup({ window: window.window })
  }

  /**
   * @param {import('electron').Event} event
   * @param {ContextMenuParamsEx} params
   * @returns {import('electron').MenuItem[] | Promise<import('electron').MenuItem[]>}
   */
  function extensionGroup (event, params) {
    // Only ever invoked from `pageContextMenu`, which is only attached when
    // the browser view exists.
    if (!extensions || !window.web) return []
    return extensions.listContextMenuForEvent(window.web, event, params)
  }

  /**
   * @param {ContextMenuParamsEx} params
   * @param {boolean} [showRedo]
   */
  function historyBufferGroup ({ editFlags, isEditable }, showRedo = true) {
    return !isEditable
      ? null
      : [
          new MenuItem({
            label: 'Undo',
            enabled: editFlags.canUndo,
            accelerator: 'CommandOrControl+Z',
            role: 'undo'
          }),
          new MenuItem({
            label: 'Redo',
            enabled: editFlags.canRedo,
            visible: showRedo,
            accelerator: 'CommandOrControl+Y',
            role: 'redo'
          })
        ]
  }

  /**
   * @param {ContextMenuParamsEx} params
   * @param {boolean} [showRedo]
   */
  function editGroup ({ editFlags, isEditable, selectionText }, showRedo = true) {
    return !isEditable && !selectionText
      ? null
      : [
          new MenuItem({
            label: 'Cut',
            enabled: editFlags.canCut,
            accelerator: 'CommandOrControl+X',
            role: 'cut'
          }),
          new MenuItem({
            label: 'Copy',
            enabled: editFlags.canCopy,
            accelerator: 'CommandOrControl+C',
            role: 'copy'
          }),
          new MenuItem({
            label: 'Paste',
            enabled: editFlags.canPaste,
            accelerator: 'CommandOrControl+P',
            role: 'paste'
          }),
          new MenuItem({
            label: 'Delete',
            enabled: editFlags.canDelete,
            role: 'delete'
          }),
          new MenuItem({
            type: 'separator'
          }),
          new MenuItem({
            label: 'Select All',
            enabled: editFlags.canSelectAll,
            accelerator: 'CommandOrControl+A',
            role: 'selectAll'
          })
        ]
  }

  /**
   * @param {import('electron').WebContents} wc
   * @param {ContextMenuParamsEx} params
   */
  function navigationGroup (wc, { mediaType, isEditable }) {
    return mediaType !== 'none' || isEditable
      ? null
      : [
          new MenuItem({
            label: 'Back',
            enabled: wc.navigationHistory.canGoBack(),
            click: () => wc.goBack()
          }),
          new MenuItem({
            label: 'Forward',
            enabled: wc.navigationHistory.canGoForward(),
            click: () => wc.goForward()
          }),
          new MenuItem({
            label: 'Reload',
            click: () => wc.reload()
          }),
          new MenuItem({
            label: 'Hard Reload',
            click: () => wc.reloadIgnoringCache()
          })
        ]
  }

  /**
   * @param {import('electron').WebContents} wc
   * @param {ContextMenuParamsEx} params
   */
  function developmentGroup (wc, { x, y }) {
    return [
      new MenuItem({
        label: 'Inspect',
        click () {
          wc.inspectElement(x, y)
          if (wc.isDevToolsOpened()) wc.devToolsWebContents?.focus()
        }
      })
    ]
  }

  /**
   * @param {ContextMenuParamsEx} params
   */
  function linkGroup ({ linkURL, linkText, selectionText, frameURL, pageURL }) {
    const items = []

    if (linkURL.length) {
      items.push(
        new MenuItem({
          label: 'Open link in new window',
          click: () => createWindow(linkURL)
        }),
        new MenuItem({
          label: 'Copy link address',
          click: () => clipboard.writeText(linkURL)
        }),
        new MenuItem({
          label: 'Copy link text',
          click: () => clipboard.writeText(linkText)
        })
      )
    }

    if (selectionText) {
      const url = new URL(frameURL || pageURL)
      url.hash = `#$:~:text=${encodeURIComponent(selectionText)}`
      items.push(
        new MenuItem({
          label: 'Copy link text',
          click: () => clipboard.writeText(url.href)
        })
      )
    }

    return items.length ? items : null
  }

  /**
   * @param {ContextMenuParamsEx} params
   */
  function saveGroup ({ srcURL }) {
    return !srcURL.length
      ? null
      : [
          new MenuItem({
            label: 'Copy source address',
            click: () => clipboard.writeText(srcURL)
          }),
          new MenuItem({
            label: 'Save As',
            click: () => saveAs(srcURL)
          })
        ]
  }

  /**
   * @param {string} link
   * @param {import('electron').BrowserWindow} [browserWindow]
   */
  async function saveAs (link, browserWindow) {
    await window.web?.downloadURL(link)
  }
}
