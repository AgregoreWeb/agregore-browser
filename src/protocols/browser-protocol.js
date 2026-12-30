/* global Response, ReadableStream */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import mime from 'mime'
import ScopedFS from 'scoped-fs'

import { version, dependencies as packageDependencies } from '../version.js'

/** @type {Array<(path: string) => string>} */
const CHECK_PATHS = [
  (path) => path,
  (path) => path + 'index.html',
  (path) => path + 'index.md',
  (path) => path + '/index.html',
  (path) => path + '/index.md',
  (path) => path + '.html',
  (path) => path + '.md'
]

const pagesURL = new URL('../pages', import.meta.url)
const pagesPath = fileURLToPath(pagesURL)

const fs = new ScopedFS(pagesPath)

/**
 * @param {import('../config.js').ConfigData} config
 */
export default async function createHandler (config) {
  return { handler: protocolHandler, close }

  function close () {}

  /**
   * @param {Request} req
   */
  async function protocolHandler (req) {
    const { url } = req

    const parsed = new URL(url)
    const { pathname, hostname } = parsed
    const toResolve = path.join(hostname, pathname)

    if (hostname === 'about') {
      const status = 200

      const packagesToRender = [
        'hypercore-fetch',
        'hyper-sdk',
        'bt-fetch',
        'gun-fetch',
        'gemini-fetch'
      ]

      /** @type {Record<string, string>} */
      const dependencies = {}
      for (const name of packagesToRender) {
        dependencies[name] = /** @type {Record<string, string>} */ (packageDependencies)[name]
      }

      const aboutInfo = {
        version,
        dependencies
      }

      const body = JSON.stringify(aboutInfo, null, '\t')

      const headers = {
        'Access-Control-Allow-Origin': '*',
        'Allow-CSP-From': 'agregore://welcome',
        'Content-Type': 'application/json'
      }

      return new Response(body, {
        status,
        headers
      })
    } else if ((hostname === 'theme') && (pathname === '/vars.css')) {
      const status = 200

      const themes = Object
        .keys(config.theme)
        .map((name) => `  --ag-theme-${name}: ${config.theme[name]};`)
        .join('\n')

      const body = `
:root {
  --ag-color-purple: #6e2de5;
  --ag-color-black: #111111;
  --ag-color-white: #F2F2F2;
  --ag-color-green: #2de56e;
}

:root {
${themes}

  --browser-theme-font-family: var(--ag-theme-font-family);
  --browser-theme-background: var(--ag-theme-background);
  --browser-theme-page-background: var(--ag-theme-page);
  --browser-theme-text-color: var(--ag-theme-text);
  --browser-theme-primary-highlight: var(--ag-theme-primary);
  --browser-theme-secondary-highlight: var(--ag-theme-secondary);
  --browser-theme-border-radius: var(--ag-theme-border-radius);
  --browser-theme-border-color: var(--ag-theme-border-color);
}
`

      const headers = {
        'Access-Control-Allow-Origin': '*',
        'Allow-CSP-From': '*',
        'Cache-Control': 'no-cache',
        'Content-Type': 'text/css'
      }

      return new Response(body, {
        status,
        headers
      })
    } else if ((hostname === 'theme') && (pathname === '/base.css')) {
      const status = 200
      const headers = {
        'Access-Control-Allow-Origin': '*',
        'Allow-CSP-From': '*',
        'Cache-Control': 'no-cache',
        'Content-Type': 'text/css'
      }

      const data = fs.createReadStream('theme/style.css')
      const body = nodeReadableToWebReadable(data)

      return new Response(body, {
        status,
        headers
      })
    }

    try {
      const resolvedPath = await resolveFile(toResolve)
      const status = 200

      const contentType = mime.getType(resolvedPath) || 'text/plain'

      const data = fs.createReadStream(resolvedPath)
      const body = nodeReadableToWebReadable(data)

      const headers = {
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache',
        'Content-Type': contentType
      }

      return new Response(body, {
        status,
        headers
      })
    } catch (e) {
      const status = 404

      const data = fs.createReadStream('404.html')
      const body = nodeReadableToWebReadable(data)

      const headers = {
        'Access-Control-Allow-Origin': '*',
        'Allow-CSP-From': '*',
        'Cache-Control': 'no-cache',
        'Content-Type': 'text/html'
      }

      return new Response(body, {
        status,
        headers
      })
    }
  }
}

/**
 * @param {string} path
 */
async function resolveFile (path) {
  for (const toTry of CHECK_PATHS) {
    const tryPath = toTry(path)
    if (await exists(tryPath)) return tryPath
  }
  throw new Error('Not Found')
}

/**
 * @param {string} path
 */
function exists (path) {
  return new Promise((resolve, reject) => {
    fs.stat(path, /** @type {(err: NodeJS.ErrnoException | null, stat: import('node:fs').Stats) => void} */ (err, stat) => {
      if (err) {
        if (err.code === 'ENOENT') resolve(false)
        else reject(err)
      } else resolve(stat.isFile())
    })
  })
}

/**
 * Bridge a Node readable stream into a web `ReadableStream` for `Response`.
 * @param {import('node:stream').Readable} nodeReadable
 * @returns {ReadableStream}
 */
function nodeReadableToWebReadable (nodeReadable) {
  return new ReadableStream({
    start (controller) {
      nodeReadable.on('data', (chunk) => {
        controller.enqueue(chunk)
      })
      nodeReadable.on('end', () => {
        controller.close()
      })
      nodeReadable.on('error', (err) => controller.error(err))
    }
  })
}
