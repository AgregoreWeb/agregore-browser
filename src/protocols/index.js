import { app as ElectronApp, protocol as ElectronProtocol } from 'electron'

import createHyperHandler from './hyper-protocol.js'
import createHyperHttpHandler from './hyper-http-protocol.js'
import createBrowserHandler from './browser-protocol.js'
import createGeminiHandler from './gemini-protocol.js'
import createBTHandler from './bt-protocol.js'
import createMagnetHandler from './magnet-protocol.js'
import createRawHTTPSHandler from './raw-http-protocol.js'
import createDIDHandler from './did-protocol.js'

/** @import { LocalSiteTracker } from '../localsites.js' */

const P2P_PRIVILEGES = {
  standard: true,
  secure: true,
  allowServiceWorkers: true,
  supportFetchAPI: true,
  bypassCSP: false,
  corsEnabled: true,
  stream: true
}

const BROWSER_PRIVILEGES = {
  standard: true,
  secure: true,
  allowServiceWorkers: true,
  supportFetchAPI: true,
  bypassCSP: false,
  corsEnabled: true,
  stream: true
}

const LOW_PRIVILEGES = {
  standard: false,
  secure: false,
  allowServiceWorkers: false,
  supportFetchAPI: false,
  bypassCSP: false,
  corsEnabled: true
}

/** @type {(() => Promise<void>|void)[]} */
const onCloseHandlers = []

export async function close () {
  await Promise.all(onCloseHandlers.map((handler) => handler()))
}

/**
 * @param {import('electron').Protocol} [protocol]
 */
export function registerPrivileges (protocol = ElectronProtocol) {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'https+raw', privileges: P2P_PRIVILEGES },
    { scheme: 'hyper+http', privileges: P2P_PRIVILEGES },
    { scheme: 'hyper', privileges: P2P_PRIVILEGES },
    { scheme: 'gemini', privileges: P2P_PRIVILEGES },

    { scheme: 'bittorrent', privileges: P2P_PRIVILEGES },
    { scheme: 'bt', privileges: P2P_PRIVILEGES },
    { scheme: 'agregore', privileges: BROWSER_PRIVILEGES },
    { scheme: 'browser', privileges: BROWSER_PRIVILEGES },
    { scheme: 'magnet', privileges: LOW_PRIVILEGES },
    { scheme: 'did', privileges: LOW_PRIVILEGES }
  ])
}

/**
 * @param {import('electron').App} [app]
 */
export function setAsDefaultProtocolClient (app = ElectronApp) {
  console.log('Setting as default handlers')

  app.setAsDefaultProtocolClient('agregore')
  app.setAsDefaultProtocolClient('hyper')
  app.setAsDefaultProtocolClient('hyper+http')
  app.setAsDefaultProtocolClient('gemini')
  app.setAsDefaultProtocolClient('bittorrent')
  app.setAsDefaultProtocolClient('bt')
}

/**
 * Set up protocols on a given session
 * @param {import('electron').Session} session
 * @param {LocalSiteTracker} tracker
 * @param {import('../config.js').ConfigData} config
 * @param {import('electron').Protocol} [protocol]
 */
export async function setupProtocols (session, tracker, config, protocol = ElectronProtocol) {
  const {
    hyperOptions,
    hyperHttpOptions,
    btOptions,
    didOptions
  } = config

  const { protocol: sessionProtocol } = session

  const { handler: browserProtocolHandler } = await createBrowserHandler(config)
  sessionProtocol.handle('agregore', browserProtocolHandler)
  protocol.handle('agregore', browserProtocolHandler)
  sessionProtocol.handle('browser', browserProtocolHandler)
  protocol.handle('browser', browserProtocolHandler)

  console.log('Registering hyper handlers')

  const {
    handler: hyperProtocolHandler,
    close: closeHyper
  } = await createHyperHandler(hyperOptions, session, tracker)
  onCloseHandlers.push(closeHyper)
  sessionProtocol.handle('hyper', hyperProtocolHandler)
  protocol.handle('hyper', hyperProtocolHandler)

  const {
    handler: hyperHttpProtocolHandler,
    close: closeHyperHttp
  } = await createHyperHttpHandler(hyperHttpOptions, session)
  onCloseHandlers.push(closeHyperHttp)
  sessionProtocol.handle('hyper+http', hyperHttpProtocolHandler)
  protocol.handle('hyper+http', hyperHttpProtocolHandler)

  console.log('Registering gemini handlers')

  const { handler: geminiProtocolHandler } = await createGeminiHandler()
  sessionProtocol.handle('gemini', geminiProtocolHandler)
  protocol.handle('gemini', geminiProtocolHandler)

  console.log('Registering bittorrent handlers')

  const {
    handler: btHandler,
    close: closeBT
  } = await createBTHandler(btOptions, session)
  onCloseHandlers.push(closeBT)
  sessionProtocol.handle('bittorrent', btHandler)
  protocol.handle('bittorrent', btHandler)
  sessionProtocol.handle('bt', btHandler)
  protocol.handle('bt', btHandler)

  const magnetHandler = await createMagnetHandler()
  sessionProtocol.handle('magnet', magnetHandler)
  protocol.handle('magnet', magnetHandler)

  console.log('Registering raw HTTPS handler')

  const { handler: rawHTTPSHandler } = await createRawHTTPSHandler()
  sessionProtocol.handle('https+raw', rawHTTPSHandler)

  const didHandler = await createDIDHandler(didOptions)
  sessionProtocol.handle('did', didHandler)
  protocol.handle('did', didHandler)
}
