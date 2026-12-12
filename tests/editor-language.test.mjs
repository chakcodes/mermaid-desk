import test from 'node:test'
import assert from 'node:assert/strict'
import { completions, diagramTypes, initEditor } from '../web/editor-language.ts'
import { keywords } from '../vendor/live/monacoExtra.ts'

test('desktop and touch completion share the upstream vocabulary, including aliases', () => {
  for (const group of Object.values(keywords)) {
    for (const type of group.typeKeywords) {
      assert.ok(diagramTypes.has(type))
      assert.deepEqual(completions('---\r\ntitle: Demo\r\n---\r\n%% note\r\n' + type + '\r\n'), [
        ...new Set([...group.blockKeywords, ...group.keywords])
      ])
    }
  }
  assert.ok(completions('flowchart-v2 TD\n').includes('subgraph'))
  assert.ok(completions('').includes('mindmap'))
})

test('the upstream grammar retains the client tokenizer and word boundaries', () => {
  let grammar, config
  initEditor({
    languages: {
      register() {},
      setMonarchTokensProvider(id, value) {
        grammar = value
      },
      registerCompletionItemProvider() {},
      setLanguageConfiguration(id, value) {
        config = value
      }
    },
    editor: { defineTheme() {} }
  })
  assert.equal(grammar.start, 'root')
  assert.deepEqual('中文 flowchart-v2'.match(config.wordPattern), ['中文', 'flowchart-v2'])
  const tokens = grammar.tokenizer
  const title = tokens.root.find(([rule]) => rule.test('flowchart-v2 TD'))
  assert.equal(title[0].exec('flowchart-v2 TD')[0], 'flowchart-v2')
  for (const rules of Object.values(tokens)) {
    for (const [, rule] of rules) {
      if (rule?.cases?.['@default']) assert.equal(Object.keys(rule.cases).at(-1), '@default')
    }
  }
  assert.ok(
    tokens.gantt.some(([rule]) => rule instanceof RegExp && rule.exec('  Task: t,1d')?.[1] === '  Task')
  )
})
