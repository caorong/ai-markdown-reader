import { assert, test } from 'orca/testing'
import { STRINGS } from '../src/strings'
import { documentLang, findCopied, findQuote, fold, render, splitChapters } from './book'

test('books split at h1, documents with one title split at h2', () => {
  assert.deepEqual(splitChapters('# 甲\na\n# 乙\nb', STRINGS.zh).map((c) => c.title), ['甲', '乙'])
  assert.deepEqual(splitChapters('# 标题\n引言\n## 一\na\n## 二\nb', STRINGS.zh).map((c) => c.title), ['标题', '一', '二'])
})
test('headings in code fences are not chapters and no text is lost', () => {
  const source = '前言\n# 甲\n```sh\n# 注释\n```\n# 乙\nb'
  const chapters = splitChapters(source, STRINGS.zh)
  assert.deepEqual(chapters.map((c) => c.title), ['开头', '甲', '乙'])
  assert.equal(chapters.map((c) => c.source).join('\n'), source)
})
test('a repeated quote is found by its surroundings', () => {
  assert.equal(findQuote('甲买入乙。丙买入丁。', '买入', '丙', '丁'), 6)
  assert.equal(findQuote('没有', '买入', '', ''), -1)
})
test('raw HTML and unsafe links cannot run', () => {
  const html = render('<img src=x onerror=alert(1)>\n\n[点](javascript:alert(1)) ![图](a.png)')
  assert.ok(!html.includes('<img src=x'))
  assert.ok(!html.includes(' href='))
  assert.ok(html.includes('data-src="a.png"'))
})

test('the document language comes from its text, not from a few foreign words', () => {
  assert.equal(documentLang('逆向投资 contrarian investing 的关键在于估值是否足够低'), 'zh-CN')
  assert.equal(documentLang('The word 仁 has no single English equivalent in this book.'), 'en')
  assert.equal(documentLang('これは日本語の文章です。投資について書いてあります。'), 'ja')
})

test('a copied quote is found despite line breaks and quote marks, but not when reworded', () => {
  const text = '前文。他说“先写\n证据”，再加仓。后文'
  const found = findCopied(fold(text), '他说"先写证据"，再加仓。\n')!
  assert.equal(text.slice(found.start, found.end), '他说“先写\n证据”，再加仓。')
  assert.equal(findCopied(fold(text), '他说应该先写证据再加仓'), null)
  assert.equal(findCopied(fold(text), '前文。'), null)
})
