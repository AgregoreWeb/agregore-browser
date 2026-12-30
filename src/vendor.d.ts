// Ambient declarations for vendored dependencies that ship no TypeScript
// types of their own. Without these, `tsc` reports TS7016 ("Could not find a
// declaration file ... implicitly has an 'any' type") at each import site.

declare module 'mime'

declare module 'scoped-fs'

declare module 'create-torrent'

declare module 'bt-fetch'

declare module 'gemini-fetch'

declare module 'electron-extended-webextensions'