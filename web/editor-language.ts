import type * as Monaco from 'monaco-editor/editor/editor.api.js'
import { initEditor as registerMermaid, keywords } from '../vendor/live/monacoExtra.ts'

// Both native-shell renderers use the same Mermaid vocabulary, including
// diagram types for which the upstream grammar has no dedicated tokenizer.
const groups = Object.values(keywords)
export const diagramTypes = new Set([
  ...groups.flatMap((group) => group.typeKeywords),
  'mindmap',
  'timeline',
  'xychart-beta',
  'block-beta',
  'kanban',
  'architecture-beta',
  'packet-beta',
  'quadrantChart',
  'zenuml',
  'treemap-beta',
  'radar-beta'
])
export const keywordsInDiagrams = new Set(
  groups.flatMap((group) => [...group.blockKeywords, ...group.keywords])
)

export function completions(beforeWord: string): string[] {
  const diagram = beforeWord
    .replace(/^\s*---\s*\r?\n[\s\S]*?\r?\n---\s*/, '')
    .replace(/^\s*%%.*$/gm, '')
    .trimStart()
    .split(/\s/, 1)[0]
  const group = groups.find((g) => g.typeKeywords.includes(diagram))
  if (group) return [...new Set([...group.blockKeywords, ...group.keywords])]
  return diagramTypes.has(diagram) ? ['title', 'accTitle', 'accDescr'] : [...diagramTypes]
}

export const initEditor = (monacoEditor: typeof Monaco): void => {
  registerMermaid(monacoEditor)
  monacoEditor.languages.registerCompletionItemProvider('mermaid', {
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position)
      const range = new monacoEditor.Range(
        position.lineNumber,
        word.startColumn,
        position.lineNumber,
        position.column
      )
      const limit = Math.min(4096, model.getOffsetAt(range.getStartPosition()))
      const end = model.getPositionAt(limit)
      const header = model.getValueInRange(new monacoEditor.Range(1, 1, end.lineNumber, end.column))
      return {
        suggestions: completions(header).map((label) => ({
          label,
          range,
          insertText: label,
          kind: monacoEditor.languages.CompletionItemKind.Keyword
        }))
      }
    }
  })
}
