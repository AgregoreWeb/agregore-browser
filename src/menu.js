import { Menu as ElectronMenu, app as ElectronApp } from 'electron'

const isMac = process.platform === 'darwin'

/**
 * @param {Record<string, import('electron').MenuItemConstructorOptions>} actions
 * @param {object} [deps]
 * @param {import('electron').Menu} [deps.Menu]
 * @param {import('electron').App} [deps.app]
 */
export function registerMenu (actions, {
  Menu = ElectronMenu,
  app = ElectronApp
} = {}) {
  const {
    OpenDevTools,
    ViewHistory,
    ViewLocalSites,
    NewWindow,
    Forward,
    Back,
    Up,
    BackAlt,
    ForwardAlt,
    UpAlt,
    FocusURLBar,
    FindInPage,
    Reload,
    HardReload,
    LearnMore,
    DownloadPage,
    SetAsDefault,
    SetAsDefaultMagnet,
    OpenExtensionFolder,
    OpenDataFolder,
    EditConfigFile
  } = actions

  const template = [
    // { role: 'appMenu' }
    ...(isMac
      ? [{
          label: app.name,
          submenu: [
            { role: 'about' },
            { type: 'separator' },
            { role: 'services' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideothers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' }
          ]
        }]
      : []),
    // { role: 'fileMenu' }
    {
      label: 'File',
      submenu: [
        isMac ? { role: 'close' } : { role: 'quit' },
        OpenDevTools,
        ViewHistory,
        ViewLocalSites,
        NewWindow
      ]
    },
    // { role: 'editMenu' }
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        ...(isMac
          ? [
              { role: 'pasteAndMatchStyle' },
              { role: 'delete' },
              { role: 'selectAll' },
              { type: 'separator' },
              {
                label: 'Speech',
                submenu: [
                  { role: 'startspeaking' },
                  { role: 'stopspeaking' }
                ]
              }
            ]
          : [
              { role: 'delete' },
              { type: 'separator' },
              { role: 'selectAll' }
            ])
      ]
    },
    // { role: 'viewMenu' }
    {
      label: 'View',
      submenu: [
        Forward,
        Back,
        Up,
        ForwardAlt,
        BackAlt,
        UpAlt,
        FocusURLBar,
        FindInPage,
        { type: 'separator' },
        { role: 'resetzoom' },
        { role: 'zoomin' },
        { role: 'zoomout' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    // { role: 'windowMenu' }
    {
      label: 'Window',
      submenu: [
        Reload,
        HardReload,
        DownloadPage,
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac
          ? [
              { type: 'separator' },
              { role: 'front' },
              { type: 'separator' },
              { role: 'window' }
            ]
          : [
              { role: 'close' }
            ])
      ]
    },
    {
      role: 'help',
      submenu: [
        LearnMore,
        OpenExtensionFolder,
        OpenDataFolder,
        EditConfigFile,
        SetAsDefault,
        SetAsDefaultMagnet
      ]
    }
  ]

  /// / @ts-ignore
  const menu = Menu.buildFromTemplate(template)
  Menu.setApplicationMenu(menu)
}
