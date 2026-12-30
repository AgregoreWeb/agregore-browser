const { contextBridge, ipcRenderer, webFrame } = require('electron')

webFrame?.top?.executeJavaScript('window.location.href').then((url) => {
  if (url.startsWith('agregore://settings')) {
    contextBridge.exposeInMainWorld('settings', {
      save: /** @type {(args: object) => Promise<unknown>} */ args => ipcRenderer.invoke('settings-save', args),
      get: () => ipcRenderer.invoke('settings-get')
    })
  }
})
