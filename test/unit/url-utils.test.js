import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  makeHttp,
  makeHttps,
  makeWebSearch,
  isURL,
  looksLikeDomain,
  isBareLocalhost
} from '../../src/ui/url-utils.js'

const SEARCH_PROVIDER = 'https://search.example/?q=%s'

test('makeHttp prefixes http://', () => {
  assert.equal(makeHttp('localhost:8080'), 'http://localhost:8080')
})

test('makeHttps prefixes https://', () => {
  assert.equal(makeHttps('example.com'), 'https://example.com')
})

test('makeWebSearch substitutes the query param, URL-encoded', () => {
  assert.equal(
    makeWebSearch('hello world', SEARCH_PROVIDER),
    'https://search.example/?q=hello%20world'
  )
})

test('makeWebSearch replaces every %s occurrence', () => {
  assert.equal(
    makeWebSearch('a', 'https://s/?%s&next=%s'),
    'https://s/?a&next=a'
  )
})

test('isURL accepts absolute URLs', () => {
  assert.equal(isURL('https://example.com'), true)
  assert.equal(isURL('http://localhost:8080/'), true)
})

test('isURL rejects bare domains and search terms', () => {
  assert.equal(isURL('example.com'), false)
  assert.equal(isURL('hello world'), false)
})

test('isURL treats bare localhost as not a URL', () => {
  assert.equal(isURL('localhost'), false)
  assert.equal(isURL('localhost:8080'), false)
  assert.equal(isURL('localhost/'), false)
})

test('looksLikeDomain requires a dot and no whitespace', () => {
  assert.equal(looksLikeDomain('example.com'), true)
  assert.equal(looksLikeDomain('sub.example.co.uk'), true)
  assert.equal(looksLikeDomain('no-dot'), false)
  assert.equal(looksLikeDomain('has space.com'), false)
})

test('isBareLocalhost matches localhost with optional port/slash', () => {
  assert.ok(isBareLocalhost('localhost'))
  assert.ok(isBareLocalhost('localhost:3000'))
  assert.ok(isBareLocalhost('localhost/'))
  assert.ok(isBareLocalhost('localhost:3000/'))
  assert.ok(!isBareLocalhost('localhost.example.com'))
  assert.ok(!isBareLocalhost('mylocalhost'))
})