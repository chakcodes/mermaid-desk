declare module '*?inline-worker' {
  const source: string
  export default source
}
// Side-effect only contributions, distributed by Monaco without .d.ts files.
declare module 'monaco-editor/editor/contrib/*'
declare module 'monaco-editor/editor/browser/coreCommands.js'
declare module 'monaco-editor/features/find/register.js'
