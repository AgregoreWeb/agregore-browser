// Service worker fixture for the sw-llm Electron integration test.
// Uses the `llm` / `_agregoreLLM` globals installed by the llm preload
// script's service-worker realm and answers a MessagePort round-trip.

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', () => self.clients.claim())

self.addEventListener('message', async (event) => {
  const result = {
    hasLLM: typeof llm === 'object' && llm !== null,
    hasBridge: typeof _agregoreLLM === 'object' && _agregoreLLM !== null,
    supported: null,
    error: null
  }
  try {
    result.supported = await llm.isSupported()
  } catch (e) {
    result.error = String(e)
  }
  event.ports[0].postMessage(result)
})