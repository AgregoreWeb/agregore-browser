import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isPine64Model } from '../../src/platform.js'

test('isPine64Model matches Pine64 device-tree models', () => {
  assert.equal(isPine64Model('Pine64 PinePhone'), true)
  assert.equal(isPine64Model('PINE64 PinePhone'), true)
  assert.equal(isPine64Model('Pine64 PinePhone Pro'), true)
  assert.equal(isPine64Model('Pine64 PineTab'), true)
  // Device tree strings are NUL-terminated and may carry whitespace.
  assert.equal(isPine64Model('Pine64 PinePhone\0'), true)
  assert.equal(isPine64Model('  Pine64 PineBook Pro  '), true)
})

test('isPine64Model rejects other boards', () => {
  assert.equal(isPine64Model('Khadas Edge2'), false)
  assert.equal(isPine64Model('PINEBOOK'), false)
  assert.equal(isPine64Model('Rockchip RK3588'), false)
  assert.equal(isPine64Model(''), false)
})
