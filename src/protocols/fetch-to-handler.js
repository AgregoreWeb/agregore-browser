/* global Response, Headers */

/**
 * A lazily-loaded fetch implementation. Some implementations (e.g. the
 * bittorrent fetch) also expose lifecycle hooks for tearing down their client.
 *
 * @typedef {((request: Request) => Promise<Response>) & {
 *   close?: () => Promise<void>,
 *   destroy?: () => Promise<void>
 * }} ManagedFetch
 */

export const CORS_HEADERS = [
  'Access-Control-Allow-Origin',
  'Allow-CSP-From',
  'Access-Control-Allow-Headers',
  'Access-Control-Allow-Methods',
  'Access-Control-Request-Headers'
]

/**
 * @param {() => Promise<ManagedFetch>} getFetch
 * @param {import('electron').Session} [session]
 */
export default function fetchToHandler (getFetch, session) {
  /** @type {ManagedFetch | null} */
  let hasFetch = null
  /** @type {Promise<ManagedFetch> | null} */
  let loadingFetch = null

  async function load () {
    if (hasFetch) return hasFetch
    if (loadingFetch) return loadingFetch

    loadingFetch = Promise.resolve().then(getFetch).then((fetch) => {
      hasFetch = fetch
      loadingFetch = null
      return fetch
    }).catch((e) => {
      loadingFetch = null
      throw e
    })

    return loadingFetch
  }

  const close = async () => {
    if (loadingFetch) {
      await loadingFetch
      await close()
    } else if (hasFetch) {
      if (hasFetch.close) await hasFetch.close()
      else if (hasFetch.destroy) await hasFetch.destroy()
    }
  }

  return { handler: protocolHandler, close }

  /**
   * @param {Request} request
   */
  async function protocolHandler (request) {
    try {
      // Lazy load fetch implementation
      const fetch = await load()

      const response = await fetch(request)
      try {
        for (const header of CORS_HEADERS) {
          response.headers.set(header, '*')
        }
      } catch {
        const newHeaders = new Headers([...response.headers])

        return new Response(response.body, {
          headers: newHeaders,
          statusText: response.statusText,
          status: response.status
        })
      }

      return response
    } catch (e) {
      console.log(e)
      return new Response(e.stack, {
        status: 500
      })
    }
  }
}
