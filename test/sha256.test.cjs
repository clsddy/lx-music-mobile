const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

const root = path.join(__dirname, '..')
const filename = path.join(root, 'src/utils/sha256.ts')
const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText
const modExports = {}
new Function('exports', 'module', code)(modExports, { exports: modExports })
const { sha256Hex } = modExports

const expected = value => crypto.createHash('sha256').update(value, 'utf8').digest('hex')

test('sha256Hex matches standard vectors and unicode input', () => {
  const samples = [
    '',
    'abc',
    'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
    'hello world',
    '中文😀 emoji',
    'a'.repeat(55),
    'a'.repeat(56),
    'a'.repeat(64),
    'a'.repeat(1000),
    '你'.repeat(100),
  ]
  for (const sample of samples) {
    assert.equal(sha256Hex(sample), expected(sample), `sha256 mismatch for length ${sample.length}`)
  }
})

test('sha256Hex cache returns correct value for repeated and alternating inputs', () => {
  const a = 'x'.repeat(200000)
  const b = 'y'.repeat(200000)
  const hashA = expected(a)
  const hashB = expected(b)
  assert.equal(sha256Hex(a), hashA)
  assert.equal(sha256Hex(a), hashA)
  assert.equal(sha256Hex(b), hashB)
  assert.equal(sha256Hex(a), hashA)
  assert.equal(sha256Hex(''), expected(''))
})
