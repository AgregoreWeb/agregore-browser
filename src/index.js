import { app, BrowserWindow, session, Menu, Tray, dialog } from 'electron'

import { Browser } from './browser.js'

const browser = new Browser({ app, BrowserWindow, session, Menu, Tray, dialog })

browser.ready().catch((e) => {
  console.error(e)
  process.exit(1)
})
