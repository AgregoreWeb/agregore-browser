import fetchToHandler from './fetch-to-handler.js'

/**
 *
 * @param {object} options
 * @param {import('electron').Session} session
 * @returns
 */
export default async function createHandler (options = {}, session) {
  return fetchToHandler(async () => {
    const { default: makeHyperHttpFetch } = await import('hyper-http-fetch')

    const fetch = await makeHyperHttpFetch({})

    // hyper-http-fetch is typed against `undici`'s Request/Response, which are
    // not structurally compatible with the DOM globals that Electron's
    // protocol handlers pass in. At runtime they interoperate fine.
    return /** @type {import('./fetch-to-handler.js').ManagedFetch} */ (
      /** @type {unknown} */ (fetch)
    )
  }, session)
}
