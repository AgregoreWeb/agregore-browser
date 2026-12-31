/**
 * Pure URL-classification helpers shared by the omnibox. Extracted from
 * omni-box.js so they can be unit-tested without a DOM.
 */

const WEB_SEARCH_QUERY_PARAM = /%s/gi

/**
 * @param {string} query
 */
export function makeHttp (query) {
  return `http://${query}`
}

/**
 * @param {string} query
 */
export function makeHttps (query) {
  return `https://${query}`
}

/**
 * @param {string} query
 * @param {string} searchProvider
 */
export function makeWebSearch (query, searchProvider) {
  return searchProvider.replaceAll(WEB_SEARCH_QUERY_PARAM, encodeURIComponent(query))
}

/**
 * @param {string} string
 */
export function isURL (string) {
  try {
    // localhost: is a valid url apparently!
    if (isBareLocalhost(string)) return false
    return !!new URL(string)
  } catch {
    return false
  }
}

/**
 * @param {string} string
 */
export function looksLikeDomain (string) {
  return !string.match(/\s/) && string.includes('.')
}

/**
 * @param {string} string
 */
export function isBareLocalhost (string) {
  return string.match(/^localhost(:[0-9]+)?\/?$/)
}
