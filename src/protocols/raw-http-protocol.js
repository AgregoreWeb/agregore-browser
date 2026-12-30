import fetchToHandler from './fetch-to-handler.js'

export default async function createHandler () {
  return fetchToHandler(async () => {
    /**
     * @param {Request} request
     */
    return async function rawFetch (request) {
      const finalURL = request.url.replace('https+raw:', 'https:')
      const response = await fetch(finalURL, {
        headers: request.headers,
        redirect: 'follow',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer'
      })

      return response
    }
  })
}
