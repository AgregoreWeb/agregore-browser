const DEFAULT_PAGE = 'agregore://welcome'
const DEFAULT_SEARCH_PROVIDER = 'https://noai.duckduckgo.com/?ia=web&q=%s'

const webview = $('#view')
// Kyran: Using variable name "top" causes issues for some reason? I would assume it's because of another one of the UI scripts but it doesn't seem like that's the case.
const nav = $('#top')
const search = $('#search')
const find = $('#find')
const actions = $('#actions')

const currentWindow = window.getCurrentWindow()

const pageTitle = $('title')

const searchParams = new URL(window.location.href).searchParams

const toNavigate = searchParams.has('url') ? searchParams.get('url') : DEFAULT_PAGE

const rawFrame = searchParams.get('rawFrame') === 'true'
const noNav = searchParams.get('noNav') === 'true'

const searchProvider = searchParams.has('searchProvider') ? searchParams.get('searchProvider') : DEFAULT_SEARCH_PROVIDER
window.searchProvider = searchProvider // Used by omni-box.js

if (rawFrame) nav.classList.toggle('hidden', true)

/** @type {AbortController | null} */
let searchAborter = null

window.addEventListener('load', () => {
  if (noNav) return
  console.log('toNavigate', toNavigate)
  currentWindow.loadURL(toNavigate)
  webview.emitResize()
})

search.addEventListener('back', () => {
  currentWindow.goBack()
})

search.addEventListener('forward', () => {
  currentWindow.goForward()
})

search.addEventListener('up', () => {
  const next = search.src.endsWith('/') ? '../' : './'
  currentWindow.loadURL(new URL(next, search.src).href)
})

search.addEventListener('navigate', /** @type {(e: CustomEvent) => void} */ ({ detail }) => {
  const { url } = detail

  navigateTo(url)
})

search.addEventListener('unfocus', async () => {
  await currentWindow.focus()
  search.src = await currentWindow.getURL()
})

search.addEventListener('search', /** @type {(e: CustomEvent) => void} */ async ({ detail }) => {
  if (searchAborter) searchAborter.abort()
  searchAborter = new AbortController()
  const { signal } = searchAborter

  const { query, searchID } = detail

  search.setSearchResults([], query, searchID)
  for await (const result of currentWindow.searchHistory(query)) {
    if (signal.aborted) break
    search.addSearchResult(result)
  }
})

webview.addEventListener('focus', () => {
  currentWindow.focus()
})

webview.addEventListener('resize', /** @type {(e: CustomEvent) => void} */ ({ detail: rect }) => {
  currentWindow.setBounds(rect)
})

currentWindow.on('navigating', /** @param {string} url */ url => {
  search.src = url
  find.hide()
  if (searchAborter) searchAborter.abort()
})

currentWindow.on('history-buttons-change', updateButtons)

currentWindow.on('page-title-updated', /** @param {string} title */ title => {
  pageTitle.innerText = title + ' - Agregore Browser'
})
currentWindow.on('enter-html-full-screen', () => {
  if (!rawFrame) nav.classList.toggle('hidden', true)
  webview.emitResize()
})
currentWindow.on('leave-html-full-screen', () => {
  if (!rawFrame) nav.classList.toggle('hidden', false)
  webview.emitResize()
})
currentWindow.on('update-target-url', /** @param {string} url */ async url => {
  search.showTarget(url)
})
currentWindow.on('browser-actions-changed', () => {
  actions.renderLatest()
})
currentWindow.on('enter-full-screen', () => {
  if (!rawFrame) nav.classList.toggle('hidden', true)
  webview.emitResize()
})
currentWindow.on('leave-full-screen', () => {
  if (!rawFrame) nav.classList.toggle('hidden', false)
  webview.emitResize()
})

currentWindow.on('update-search-provider', /** @param {string} newSearchProvider */ newSearchProvider => {
  window.searchProvider = newSearchProvider
})

find.addEventListener('next', /** @type {(e: CustomEvent) => void} */ ({ detail }) => {
  const { value, findNext } = detail

  currentWindow.findInPage(value, { findNext })
})

find.addEventListener('previous', /** @type {(e: CustomEvent) => void} */ ({ detail }) => {
  const { value, findNext } = detail

  currentWindow.findInPage(value, { forward: false, findNext })
})

find.addEventListener('hide', () => {
  currentWindow.stopFindInPage('clearSelection')
})

/**
 * @param {{ canGoBack: boolean, canGoForward: boolean }} buttons
 */
function updateButtons ({ canGoBack, canGoForward }) {
  search.setAttribute('back', canGoBack ? 'visible' : 'hidden')
  search.setAttribute('forward', canGoForward ? 'visible' : 'hidden')
}

/**
 * @param {string} query
 * @returns {any}
 */
function $ (query) {
  const element = document.querySelector(query)
  if (!element) throw new Error(`Element not found: ${query}`)
  return element
}

/**
 * @param {string} url
 */
async function navigateTo (url) {
  const currentURL = await currentWindow.getURL()
  if (currentURL === url) {
    console.log('Reloading')
    currentWindow.reload()
  } else {
    currentWindow.loadURL(url)
    currentWindow.focus()
  }
}
