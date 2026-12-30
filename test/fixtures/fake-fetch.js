/**
 * @typedef {import('../../src/protocols/fetch-to-handler.js').ManagedFetch} ManagedFetch
 */

/**
 * Build a mock ManagedFetch that records every request and replies with the
 * response produced by `responder`. This fakes the boundary that real protocol
 * handlers (hyper, gemini, bt, …) sit behind, so the shared fetch-to-handler
 * glue can be unit-tested without a network.
 *
 * @param {(request: Request) => Response | Promise<Response>} responder
 * @param {{ close?: () => Promise<void>, destroy?: () => Promise<void> }} [hooks]
 * @returns {{ fetch: ManagedFetch, calls: Request[], state: { closed: number, destroyed: number } }}
 */
export function createFakeFetch (responder, hooks = {}) {
  /** @type {Request[]} */
  const calls = []
  const state = { closed: 0, destroyed: 0 }

  /** @type {ManagedFetch} */
  const fetch = async (request) => {
    calls.push(request)
    return responder(request)
  }

  if (hooks.close) {
    fetch.close = async () => {
      state.closed++
      await hooks.close()
    }
  }

  if (hooks.destroy) {
    fetch.destroy = async () => {
      state.destroyed++
      await hooks.destroy()
    }
  }

  return { fetch, calls, state }
}
