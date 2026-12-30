/* global HTMLElement, CustomEvent, customElements */

const WEB_SEARCH_QUERY_PARAM = /%s/gi

class OmniBox extends HTMLElement {
  constructor () {
    super()
    this.firstLoad = true
    this.lastSearch = 0
  }

  /**
   * The `<section>` the navigation options render into. Defined by the static
   * markup in index.html.
   * @returns {HTMLElement}
   */
  get options () {
    return /** @type {HTMLElement} */ (document.querySelector('#' + this.getAttribute('nav-options-id')))
  }

  connectedCallback () {
    this.innerHTML = `
      <section class="omni-box-header">
        <button class="hidden omni-box-button omni-box-back" title="Go back in history">⬅</button>
        <button class="hidden omni-box-button omni-box-up" title="Go up one directory">⬆</button>
        <button class="hidden omni-box-button omni-box-forward" title="Go forward in history">➡</button>
        <form class="omni-box-form">
          <input class="omni-box-target-input" readonly></input>
          <input class="omni-box-input" title="Enter search params">
          <button class="omni-box-button" type="submit" title="Load page or Reload">⊚</button>
        </form>
      </section>
    `
    this.backButton = this.$('.omni-box-back')
    this.forwardButton = this.$('.omni-box-forward')
    this.upButton = this.$('.omni-box-up')
    this.form = this.$('.omni-box-form')
    this.input = this.$('.omni-box-input')
    this.targetUrl = this.$('.omni-box-target-input')

    this.input.addEventListener('focus', () => {
      this.input.select()
    })

    this.targetUrl.addEventListener('focus', () => {
      this.showInput()
      this.input.select()
    })

    this.input.addEventListener('blur', () => {
      this.input.blur()
    })

    this.form.addEventListener('submit', /** @param {SubmitEvent} e */ e => {
      e.preventDefault()

      const rawURL = this.getURL()

      let url = rawURL

      if (!isURL(rawURL)) {
        if (isBareLocalhost(rawURL)) {
          url = makeHttp(rawURL)
        } else if (looksLikeDomain(rawURL)) {
          url = makeHttps(rawURL)
        } else {
          url = makeWebSearch(rawURL)
        }
      }

      this.clearOptions()

      const searchID = Date.now()
      this.lastSearch = searchID

      this.dispatchEvent(new CustomEvent('navigate', { detail: { url } }))
    })
    this.input.addEventListener('input', () => {
      this.updateOptions()
    })
    this.input.addEventListener('keydown', /** @type {(e: KeyboardEvent) => void} */ ({ keyCode, key }) => {
      // Pressed down arrow
      if (keyCode === 40) this.selectNext()

      // Pressed up arrow
      if (keyCode === 38) this.selectPrevious()

      if (keyCode === 39) {
        const { selectionStart, selectionEnd, value } = this.input
        const isAtEnd = (selectionStart === value.length) && (selectionEnd === value.length)
        if (isAtEnd) this.fillWithSelected()
      }

      if (key === 'Escape') {
        this.clearOptions()
        this.input.blur()
        this.dispatchEvent(new CustomEvent('unfocus'))
      }
    })

    this.backButton.addEventListener('click', () => {
      this.dispatchEvent(new CustomEvent('back'))
    })
    this.forwardButton.addEventListener('click', () => {
      this.dispatchEvent(new CustomEvent('forward'))
    })
    this.upButton.addEventListener('click', () => {
      this.dispatchEvent(new CustomEvent('up'))
    })

    // middle mouse click paste&go
    this.input.addEventListener('paste', /** @param {ClipboardEvent} e */ e => {
      if (!e.clipboardData) return

      const url = e.clipboardData.getData('text')

      if (isURL(url)) {
        e.preventDefault()
        this.dispatchEvent(new CustomEvent('navigate', { detail: { url } }))
      }
    })
  }

  clearOptions () {
    this.options.innerHTML = ''
  }

  getURL () {
    const item = this.getSelected()

    return item ? item.dataset.url : this.input.value
  }

  /**
   * @returns {HTMLElement | null}
   */
  getSelected () {
    return /** @type {HTMLElement | null} */ (
      this.options.querySelector('[data-selected]') || this.options.firstElementChild
    )
  }

  selectNext () {
    const item = this.getSelected()

    if (!item) return

    const sibling = item.nextElementSibling

    if (!sibling) return

    item.removeAttribute('data-selected')
    sibling.setAttribute('data-selected', 'selected')
  }

  selectPrevious () {
    const item = this.getSelected()

    if (!item) return

    const sibling = item.previousElementSibling

    if (!sibling) return

    item.removeAttribute('data-selected')
    sibling.setAttribute('data-selected', 'selected')
  }

  fillWithSelected () {
    const item = this.getSelected()

    if (!item) return

    const { url } = item.dataset

    this.input.value = url
  }

  async updateOptions () {
    const query = this.input.value

    const searchID = Date.now()
    this.lastSearch = searchID

    this.clearOptions()

    if (!query) {
      return
    }

    this.dispatchEvent(new CustomEvent('search', { detail: { query, searchID } }))
  }

  /**
   * @param {Array<{ title: string, url: string }>} results
   * @param {string} query
   * @param {number} searchID
   */
  async setSearchResults (results, query, searchID) {
    if (this.lastSearch !== searchID) {
      return console.debug('Urlbar changed since query finished', this.lastSearch, searchID, query)
    }
    const finalItems = []

    if (isURL(query)) {
      finalItems.push(this.makeNavItem(query, `Go to ${query}`))
    } else if (isBareLocalhost(query)) {
      finalItems.push(this.makeNavItem(makeHttp(query), `Go to http://${query}`))
    } else if (looksLikeDomain(query)) {
      finalItems.push(this.makeNavItem(makeHttps(query), `Go to https://${query}`))
    } else {
      finalItems.push(
        this.makeNavItem(
          makeWebSearch(query),
          `Search for "${query}" on Web`
        )
      )
    }

    finalItems.push(...results
      .map(({ title, url }) => this.makeNavItem(url, `${title} - ${url}`))
    )

    this.options.replaceChildren(...finalItems)

    this.getSelected()?.setAttribute('data-selected', 'selected')
  }

  /**
   * @param {{ title: string, url: string }} result
   */
  addSearchResult ({ title, url }) {
    const item = this.makeNavItem(url, `${title} - ${url}`)
    this.options.appendChild(item)
  }

  /**
   * @param {string} url
   * @param {string} text
   */
  makeNavItem (url, text) {
    const element = document.createElement('button')
    element.classList.add('omni-box-nav-item')
    element.classList.add('omni-box-button')
    element.dataset.url = url
    element.innerText = text
    element.onclick = () => {
      this.clearOptions()

      this.dispatchEvent(new CustomEvent('navigate', { detail: { url } }))
    }
    return element
  }

  static get observedAttributes () {
    return ['src', 'back', 'forward']
  }

  /**
   * @param {string} name
   * @param {string | null} oldValue
   * @param {string} newValue
   */
  attributeChangedCallback (name, oldValue, newValue) {
    if (name === 'src') {
      this.input.value = newValue

      const { pathname } = new URL(newValue)
      const hasUpperFolders = pathname !== '/'
      this.upButton.classList.toggle('hidden', !hasUpperFolders)

      const noFocus = (new URL(window.location.href).searchParams).get('noFocus') === 'true'
      if (noFocus) {
        return
      }
      if (this.firstLoad && (newValue === window.DEFAULT_PAGE)) {
        this.firstLoad = false
        this.focus()
      }
    } if (name === 'back') {
      this.backButton.classList.toggle('hidden', newValue === 'hidden')
    } else if (name === 'forward') {
      this.forwardButton.classList.toggle('hidden', newValue === 'hidden')
    }
  }

  get src () {
    return this.input.value
  }

  set src (value) {
    this.setAttribute('src', value)
  }

  showInput (show = true) {
    this.targetUrl.classList.toggle('hidden', show)
    this.input.classList.toggle('hidden', !show)
  }

  /**
   * @param {string} url
   */
  showTarget (url) {
    this.targetUrl.value = url
    const inputSelected = this.input === document.activeElement

    if (url && !inputSelected) {
      this.showInput(false)
    } else {
      this.showInput(true)
    }
  }

  focus () {
    this.input.focus()
    this.input.select()
  }

  /**
   * @param {string} query
   * @returns {any}
   */
  $ (query) {
    const element = this.querySelector(query)
    if (!element) throw new Error(`Element not found: ${query}`)
    return element
  }

  /**
   * @param {string} rawURL
   */
  convertURL (rawURL) {
  }
}

/**
 * @param {string} query
 */
function makeHttp (query) {
  return `http://${query}`
}

/**
 * @param {string} query
 */
function makeHttps (query) {
  return `https://${query}`
}

/**
 * @param {string} query
 */
function makeWebSearch (query) {
  const searchProvider = window.searchProvider // Initialized in script.js
  return searchProvider.replaceAll(WEB_SEARCH_QUERY_PARAM, encodeURIComponent(query))
}

/**
 * @param {string} string
 */
function isURL (string) {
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
function looksLikeDomain (string) {
  return !string.match(/\s/) && string.includes('.')
}

/**
 * @param {string} string
 */
function isBareLocalhost (string) {
  return string.match(/^localhost(:[0-9]+)?\/?$/)
}

customElements.define('omni-box', OmniBox)
