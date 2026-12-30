// Ambient declarations for properties that are attached to `globalThis` at
// runtime by preload scripts and the protocol handlers, rather than being
// imported/exported as modules. These let TypeScript resolve `globalThis.X`
// accesses without per-site casts.

export {}

declare global {
  /**
   * The `_agregoreLLM` API exposed to renderer frames by `llm-preload` via
   * `contextBridge.exposeInMainWorld`. Every method is an IPC passthrough to
   * the main process, so the payloads are dynamic.
   */
  var _agregoreLLM: {
    chat: (args: any) => Promise<any>
    complete: (prompt: string, args?: any) => Promise<any>
    chatStream: (args: any) => Promise<number>
    completeStream: (prompt: string, args?: any) => Promise<number>
    iteratorNext: (id: number) => Promise<{ done: boolean, value: any }>
    iteratorReturn: (id: number) => Promise<void>
    isSupported: () => Promise<boolean>
  }

  /**
   * The `llm` convenience API installed on `globalThis` by `llm-preload`'s
   * `setUpGlobal`, wrapping the `_agregoreLLM` IPC bridge in thenable /
   * async-iterable shells.
   */
  var llm: {
    chat: (args: any) => any
    complete: (prompt: string, args?: any) => any
    isSupported: () => Promise<boolean>
  }

  /** WebTorrent DHT announce list, set by the bt-protocol handler. */
  var WEBTORRENT_ANNOUNCE: string[]

  /** The WebRTC implementation used by webtorrent, set by bt-protocol. */
  var WRTC: any
}