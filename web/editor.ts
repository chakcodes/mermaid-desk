import * as monaco from 'monaco-editor/editor/editor.api.js'
import 'monaco-editor/editor/browser/coreCommands.js'
import 'monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching.js'
import 'monaco-editor/editor/contrib/clipboard/browser/clipboard.js'
import 'monaco-editor/editor/contrib/comment/browser/comment.js'
import 'monaco-editor/editor/contrib/contextmenu/browser/contextmenu.js'
import 'monaco-editor/editor/contrib/hover/browser/hoverContribution.js'
import 'monaco-editor/editor/contrib/linesOperations/browser/linesOperations.js'
import 'monaco-editor/editor/contrib/snippet/browser/snippetController2.js'
import 'monaco-editor/editor/contrib/suggest/browser/suggestController.js'
import 'monaco-editor/editor/contrib/tokenization/browser/tokenization.js'
import 'monaco-editor/editor/contrib/wordOperations/browser/wordOperations.js'
import 'monaco-editor/features/find/register.js'
import workerSource from 'monaco-editor/editor/editor.worker.js?inline-worker'
import { initEditor } from './editor-language'
import { createTouchEditor } from './editor-touch'

export interface CodeEditor {
  getValue(): string
  /** Open a document without firing onChange or retaining another document's undo stack. */
  setValue(code: string): void
  focus(): void
  setDark(enabled: boolean): void
  /** One-based line number, null clears the current diagnostic. */
  setError(line: number | null, message?: string): void
  undo(): void
  redo(): void
  layout(): void
}

const font = '"SFMono-Regular", Menlo, Consolas, "Liberation Mono", "PingFang SC", monospace'
const theme = (dark: boolean) => (dark ? 'desk-dark' : 'desk-light')
let initialized = false

function configureMonaco() {
  if (initialized) return
  let workerUrl: string
  self.MonacoEnvironment = {
    getWorker() {
      // A single, page-scoped URL keeps file:// and the native protocol independent of a server.
      workerUrl ??= URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
      return new Worker(workerUrl)
    }
  }
  initEditor(monaco)
  for (const dark of [false, true]) {
    const ink = dark ? '#e4e4ef' : '#272a3d'
    const purple = dark ? '#b8a1ff' : '#6647df'
    monaco.editor.defineTheme(theme(dark), {
      base: dark ? 'vs-dark' : 'vs',
      inherit: true,
      colors: {
        'editor.background': dark ? '#1d1e26' : '#ffffff',
        'editor.foreground': ink,
        'editorLineNumber.foreground': dark ? '#84879d' : '#979bad',
        'editorLineNumber.activeForeground': purple,
        'editorCursor.foreground': purple,
        'editor.lineHighlightBackground': dark ? '#292839' : '#f7f6ff',
        'editor.lineHighlightBorder': '#00000000',
        'editorIndentGuide.background1': dark ? '#30313c' : '#eeedf5',
        'editor.selectionBackground': dark ? '#4d407a' : '#e3dcff',
        'editorWidget.border': dark ? '#414159' : '#dddce7',
        'editorSuggestWidget.selectedBackground': dark ? '#443b69' : '#ebe7ff',
        'editorSuggestWidget.selectedForeground': ink,
        focusBorder: purple
      },
      rules: [
        { token: 'typeKeyword', foreground: purple.slice(1), fontStyle: 'bold' },
        { token: 'keyword', foreground: dark ? '77c3ff' : '245ba8', fontStyle: 'bold' },
        { token: 'transition', foreground: dark ? 'c0a5ff' : '7357d6', fontStyle: 'bold' },
        { token: 'variable', foreground: ink.slice(1) },
        { token: 'string', foreground: dark ? '71d6bd' : '087463' },
        { token: 'number', foreground: dark ? 'ffa776' : 'b54b26' },
        { token: 'comment', foreground: dark ? '9298ac' : '777c92' }
      ]
    })
  }
  initialized = true
}

export function createEditor(
  el: HTMLElement,
  code: string,
  onChange: (code: string) => void,
  mobile: boolean,
  dark: boolean
): CodeEditor {
  if (mobile) return createTouchEditor(el, code, onChange, dark, font)
  configureMonaco()
  const view = monaco.editor.create(el, {
    value: code,
    language: 'mermaid',
    ariaLabel: 'Mermaid 源码',
    theme: theme(dark),
    fontFamily: font,
    fontSize: 14,
    lineHeight: 24,
    fontLigatures: false,
    padding: { top: 14, bottom: 16 },
    lineNumbersMinChars: 3,
    lineDecorationsWidth: 14,
    wordWrap: 'on',
    wrappingIndent: 'same',
    automaticLayout: true,
    minimap: { enabled: false },
    stickyScroll: { enabled: false },
    folding: false,
    overviewRulerLanes: 0,
    overviewRulerBorder: false,
    scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8, useShadows: false },
    scrollBeyondLastLine: false,
    renderLineHighlight: 'all',
    renderLineHighlightOnlyWhenFocus: true,
    tabSize: 2,
    insertSpaces: true,
    detectIndentation: false,
    links: false,
    unicodeHighlight: { ambiguousCharacters: false, nonBasicASCII: false },
    quickSuggestions: { other: true, comments: false, strings: false },
    wordBasedSuggestions: 'currentDocument',
    suggest: { showWords: false },
    acceptSuggestionOnEnter: 'smart',
    renderValidationDecorations: 'on'
  })
  const model = view.getModel()!
  // A flush is a programmatic model replacement. User edits include deleting the last character.
  view.onDidChangeModelContent(({ isFlush }) => {
    if (!isFlush) onChange(model.getValue())
  })

  return {
    getValue: () => model.getValue(),
    setValue(value) {
      model.setValue(value)
      monaco.editor.setModelMarkers(model, 'mermaid', [])
      view.setPosition({ lineNumber: 1, column: 1 })
      view.setScrollTop(0)
    },
    focus: () => view.focus(),
    setDark: (enabled) => monaco.editor.setTheme(theme(enabled)),
    setError(line, message = 'Mermaid 语法错误') {
      const n = line == null ? 0 : Math.max(1, Math.min(model.getLineCount(), line))
      monaco.editor.setModelMarkers(
        model,
        'mermaid',
        n
          ? [
              {
                message,
                severity: monaco.MarkerSeverity.Error,
                startLineNumber: n,
                endLineNumber: n,
                startColumn: model.getLineFirstNonWhitespaceColumn(n) || 1,
                endColumn: model.getLineMaxColumn(n)
              }
            ]
          : []
      )
    },
    undo: () => model.undo(),
    redo: () => model.redo(),
    layout: () => view.layout()
  }
}
