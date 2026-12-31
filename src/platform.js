/**
 * Platform detection helpers.
 *
 * Kept dependency-free (no electron imports) so they can be unit tested
 * under plain `node --test`.
 */

import { readFileSync } from 'node:fs'

/**
 * Read the board model string from the device tree (Linux only).
 * Returns an empty string when unavailable (non-Linux, containers, etc).
 *
 * @returns {string}
 */
export function detectDeviceModel () {
  for (const file of ['/sys/firmware/devicetree/base/model', '/proc/device-tree/model']) {
    try {
      const raw = readFileSync(file, 'utf8')
      // Device tree strings are NUL-terminated.
      return raw.replace(/\0+$/g, '').trim()
    } catch {
      // Try the next candidate.
    }
  }
  return ''
}

/**
 * Whether a device-tree model string identifies a Pine64 board
 * (PinePhone, PinePhone Pro, PineTab, etc).
 *
 * @param {string} model
 * @returns {boolean}
 */
export function isPine64Model (model) {
  return /^pine64/i.test(model.trim())
}

/**
 * Whether the current device looks like a Pine64 board.
 *
 * @returns {boolean}
 */
export function isPine64 () {
  return isPine64Model(detectDeviceModel())
}
