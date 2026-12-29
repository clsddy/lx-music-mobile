const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const test = require('node:test')
const ts = require('typescript')

const root = path.join(__dirname, '..')
const load = (file, mocks, globals = {}) => {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText
  const exports = {}
  vm.runInNewContext(code, {
    exports,
    require(name) {
      assert.ok(name in mocks, `Unexpected import: ${name}`)
      return mocks[name]
    },
    console: { log() {}, warn() {}, error() {} },
    setTimeout,
    clearTimeout,
    ...globals,
  }, { filename: file })
  return exports
}

test('preload only resolves and stores the next URL without probing audio bytes', async() => {
  let progressHandler = null
  let resolvedCalls = 0
  const api = load('src/core/init/player/preloadNextMusic.ts', {
    '@/core/music': {
      async getMusicUrl() {
        resolvedCalls++
        return 'https://example.test/next.mp3'
      },
    },
    '@/core/player/player': {
      async getNextPlayMusicInfo() {
        return {
          musicInfo: { id: 'next', source: 'kw', name: 'Next', singer: 'Singer', meta: {} },
          listId: 'default',
          isTempPlay: false,
        }
      },
      resetRandomNextMusicInfo() {},
    },
    '@/store/player/state': { musicInfo: { id: 'current' }, progress: { nowPlayTime: 0 } },
  }, {
    global: {
      i18n: { t: key => key },
      app_event: { on() {} },
      state_event: {
        on(name, handler) {
          if (name === 'playProgressChanged') progressHandler = handler
        },
      },
    },
  })
  api.default()
  assert.equal(typeof progressHandler, 'function')
  progressHandler({ maxPlayTime: 100, nowPlayTime: 94 })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(resolvedCalls, 1)
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'src/core/init/player/preloadNextMusic.ts'), 'utf8'), /isCached|checkUrl|openStream/)
})

test('player retains repository leases until replacement, stop or error', () => {
  const source = fs.readFileSync(path.join(root, 'src/core/player/player.ts'), 'utf8')
  assert.match(source, /getMusicUrlInfo/)
  assert.match(source, /activeMediaLease/)
  assert.match(source, /releaseActiveMediaLease\(\)/)
  assert.match(source, /result\.lease\?\.release\(\)/)
  assert.match(source, /setResource\(musicInfo, result\.url, (?:currentTime|playerState\.progress\.nowPlayTime), result\.quality\)/)
})
