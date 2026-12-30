import { test } from 'node:test'
import assert from 'node:assert/strict'
import fetchToHandler, { CORS_HEADERS } from '../../src/protocols/fetch-to-handler.js'
import { createFakeFetch } from '../fixtures/fake-fetch.js'

test('lazy-loads the managed fetch only once', async () => {
  let loads = 0
  const { fetch } = createFakeFetch(() => new Response('ok'))
  const { handler } = fetchToHandler(async () => {
    loads++
    return fetch
  })

  await handler(new Request('http://example.com/a'))
  await handler(new Request('http://example.com/b'))

  assert.equal(loads, 1, 'getFetch is called only on first request')
})

test('forwards the request and returns the managed fetch response', async () => {
  const { fetch, calls } = createFakeFetch((request) => {
    const path = new URL(request.url).pathname
    return new Response('body' + path)
  })
  const { handler } = fetchToHandler(async () => fetch)

  const response = await handler(new Request('http://example.com/hello'))

  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'http://example.com/hello')
  assert.equal(await response.text(), 'body/hello')
})

test('adds CORS headers to the response', async () => {
  const { fetch } = createFakeFetch(() => new Response('ok'))
  const { handler } = fetchToHandler(async () => fetch)

  const response = await handler(new Request('http://example.com/'))

  for (const header of CORS_HEADERS) {
    assert.equal(response.headers.get(header), '*', `missing CORS header ${header}`)
  }
})

test('returns a 500 response when the managed fetch throws', async () => {
  const { fetch } = createFakeFetch(() => {
    throw new Error('boom')
  })
  const { handler } = fetchToHandler(async () => fetch)

  const origLog = console.log
  console.log = () => {}
  let response
  try {
    response = await handler(new Request('http://example.com/'))
  } finally {
    console.log = origLog
  }

  assert.equal(response.status, 500)
  assert.match(await response.text(), /boom/)
})

test('returns a 500 response when loading the managed fetch rejects', async () => {
  const { handler } = fetchToHandler(async () => {
    throw new Error('load failed')
  })

  const origLog = console.log
  console.log = () => {}
  let response
  try {
    response = await handler(new Request('http://example.com/'))
  } finally {
    console.log = origLog
  }

  assert.equal(response.status, 500)
  assert.match(await response.text(), /load failed/)
})

test('close() invokes the fetch close hook', async () => {
  const { fetch, state } = createFakeFetch(() => new Response('ok'), {
    close: async () => {}
  })
  const { handler, close } = fetchToHandler(async () => fetch)

  await handler(new Request('http://example.com/'))
  await close()

  assert.equal(state.closed, 1)
  assert.equal(state.destroyed, 0)
})

test('close() falls back to destroy when there is no close hook', async () => {
  const { fetch, state } = createFakeFetch(() => new Response('ok'), {
    destroy: async () => {}
  })
  const { handler, close } = fetchToHandler(async () => fetch)

  await handler(new Request('http://example.com/'))
  await close()

  assert.equal(state.destroyed, 1)
})
