// Native touch selection, keyboard composition and soft wrapping for ArkWeb and small screens.
import { autocompletion, closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, redo, undo } from '@codemirror/commands'
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language'
import { Compartment, EditorState, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, keymap, lineNumbers, type DecorationSet } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import type { CodeEditor } from './editor'
import { completions, diagramTypes, keywordsInDiagrams } from './editor-language'

const language = StreamLanguage.define({
  name: 'mermaid',
  token(stream) {
    if (stream.eatSpace()) return null
    if (stream.match(/^%%.*/)) return 'comment'
    if (stream.match(/^(?:"[^"]*"|\[[^\]]*\]|\{[^}]*\}|\([^)]*\)|\|[^|]*\|)/)) return 'string'
    if (stream.match(/^<?[-=.]+[>ox)]*/)) return 'operator'
    if (stream.match(/^\d+(\.\d+)?/)) return 'number'
    if (stream.match(/^[A-Za-z_]+(?:-[A-Za-z]+)?\w*/)) {
      const word = stream.current()
      if (diagramTypes.has(word)) return 'typeName'
      if (keywordsInDiagrams.has(word)) return 'keyword'
      return 'variableName'
    }
    stream.next()
    return null
  }
})

const diagnostics = StateEffect.define<DecorationSet>()
const markers = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(current, change) {
    for (const effect of change.effects) {
      if (effect.is(diagnostics)) return effect.value
    }
    return change.docChanged ? Decoration.none : current
  },
  provide: (field) => EditorView.decorations.from(field)
})

function theme(dark: boolean) {
  const purple = dark ? '#b8a1ff' : '#6647df'
  return [
    EditorView.theme(
      {
        '&': { color: dark ? '#e4e4ef' : '#272a3d', backgroundColor: dark ? '#1d1e26' : '#fff' },
        '.cm-content': { caretColor: purple },
        '.cm-gutters': { background: 'transparent', color: dark ? '#9298ac' : '#888ea3', border: 'none' },
        '.cm-error-line': { background: dark ? '#553038' : '#ffeded', boxShadow: 'inset 2px 0 #df425a' },
        '.cm-tooltip-autocomplete': { borderRadius: '6px' },
        '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: purple, color: '#fff' }
      },
      { dark }
    ),
    syntaxHighlighting(
      HighlightStyle.define([
        { tag: tags.typeName, color: purple, fontWeight: 'bold' },
        { tag: tags.keyword, color: dark ? '#77c3ff' : '#245ba8', fontWeight: 'bold' },
        { tag: tags.string, color: dark ? '#71d6bd' : '#087463' },
        { tag: tags.number, color: dark ? '#ffa776' : '#b54b26' },
        { tag: tags.operator, color: purple, fontWeight: 'bold' },
        { tag: tags.comment, color: dark ? '#9298ac' : '#777c92' }
      ])
    )
  ]
}

export function createTouchEditor(
  el: HTMLElement,
  code: string,
  onChange: (code: string) => void,
  dark: boolean,
  font: string
): CodeEditor {
  const colors = new Compartment()
  // CodeMirror's default parser accepts LF, CRLF and CR, including mixed clipboard
  // input. A fixed lineSeparator would treat other separators as literal text.
  let lineBreak = '\n'
  const valueOf = ({ doc }: EditorState) => doc.sliceString(0, doc.length, lineBreak)
  const extensions = [
    lineNumbers(),
    language,
    markers,
    history(),
    closeBrackets(),
    keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap]),
    EditorState.tabSize.of(2),
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({
      'aria-label': 'Mermaid 源码',
      spellcheck: 'false',
      autocorrect: 'off',
      autocapitalize: 'off'
    }),
    EditorView.theme({
      '&': { height: '100%' },
      '&.cm-focused': { outline: 'none' },
      '.cm-content': { padding: '12px 8px' },
      '.cm-lineNumbers .cm-gutterElement': { padding: '0 5px 0 10px' },
      '.cm-scroller': { overflow: 'auto', fontFamily: font, fontSize: '14px', lineHeight: '24px' }
    }),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) onChange(valueOf(update.state))
    }),
    autocompletion({
      override: [
        (ctx) => {
          const token = ctx.matchBefore(/[\w-]+/)
          if (!token && !ctx.explicit) return null
          const from = token?.from ?? ctx.pos
          const header = ctx.state.sliceDoc(0, Math.min(4096, from))
          return { from, options: completions(header).map((label) => ({ label, type: 'keyword' })) }
        }
      ]
    })
  ]
  function state(doc: string) {
    lineBreak = doc.includes('\r\n') && !/(^|[^\r])\n/.test(doc) ? '\r\n' : '\n'
    return EditorState.create({
      doc,
      extensions: [extensions, colors.of(theme(dark))]
    })
  }
  const view = new EditorView({ state: state(code), parent: el })
  return {
    getValue: () => valueOf(view.state),
    setValue(value) {
      view.setState(state(value))
      view.scrollDOM.scrollTop = 0
    },
    focus: () => view.focus(),
    setDark(enabled) {
      dark = enabled
      view.dispatch({ effects: colors.reconfigure(theme(enabled)) })
    },
    setError(line, message = 'Mermaid 语法错误') {
      const n = line == null ? 0 : Math.max(1, Math.min(view.state.doc.lines, line))
      const mark = n
        ? Decoration.set([
            Decoration.line({ attributes: { class: 'cm-error-line', title: message } }).range(
              view.state.doc.line(n).from
            )
          ])
        : Decoration.none
      view.dispatch({ effects: diagnostics.of(mark) })
    },
    undo: () => undo(view),
    redo: () => redo(view),
    layout: () => view.requestMeasure()
  }
}
