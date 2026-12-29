const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const test = require('node:test')
const ts = require('typescript')

const root = path.join(__dirname, '..')

function loadTs(file, mocks, globals = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText
  const exports = {}
  vm.runInNewContext(code, {
    exports,
    require(name) {
      assert.ok(name in mocks, `Unexpected import: ${name}`)
      return mocks[name]
    },
    console,
    ...globals,
  }, { filename: file })
  return exports
}

test('iOS Bluetooth lyrics do not call the Android desktop-lyric event bridge', async() => {
  let sends = 0
  const api = loadTs('src/core/desktopLyric.ts', {
    'react-native': { Platform: { OS: 'ios' } },
    '@/utils/nativeModules/lyricDesktop': {
      async setSendLyricTextEvent() { sends++ },
      async setLyric() { throw new Error('should not set desktop lyric on iOS') },
    },
    '@/store/setting/state': { setting: {} },
    '@/store/player/state': {},
    '@/utils/simplify-chinese-main': { tranditionalize: value => value },
    '@/plugins/player/utils': { getPosition: async() => 0 },
    '@/core/lyricInfo': { getLyricPayload: () => ({ lyric: '', tlrc: '', rlrc: '' }) },
  }, { global: { lx: {} } })

  await api.showRemoteLyric(true)
  assert.equal(sends, 0)
})

test('TX lyric song id lookups share one in-flight promise per songmid', async() => {
  let calls = 0
  let resolveInfo
  const infoPromise = new Promise(resolve => { resolveInfo = resolve })
  const api = loadTs('src/utils/musicSdk/tx/lyric.js', {
    '../../request': { httpFetch() { throw new Error('unexpected request') } },
    './musicInfo': {
      __esModule: true,
      default(songmid) {
        calls++
        assert.equal(songmid, 'mid-a')
        return infoPromise
      },
    },
    './qrcDecode': { decodeQrc: async value => value },
  })

  const first = api.default.getSongId({ songmid: 'mid-a' })
  const second = api.default.getSongId({ songmid: 'mid-a' })
  assert.equal(calls, 1)
  resolveInfo({ songId: 'song-1' })
  assert.deepEqual(await Promise.all([first, second]), ['song-1', 'song-1'])
})

test('lyric parser switches retain the configured playback rate', async() => {
  const lrcInstances = []
  const lxInstances = []
  class FakeParser {
    constructor(options) {
      this.options = options
      this.rate = 1
      this.lyric = ''
    }
    setPlaybackRate(rate) { this.rate = rate }
    setLyric(lyric) { this.lyric = lyric }
    play() {}
    pause() {}
  }
  class FakeLxParser extends FakeParser {
    constructor(options) {
      super(options)
      lxInstances.push(this)
    }
  }
  const api = loadTs('src/plugins/lyric.ts', {
    react: {
      useEffect() {},
      useState(value) { return [value, () => {}] },
    },
    'lrc-file-parser': {
      __esModule: true,
      default: class extends FakeParser {
        constructor(options) {
          super(options)
          lrcInstances.push(this)
        }
      },
    },
    './lxLyricPlayer': { __esModule: true, default: FakeLxParser },
  })

  await api.init()
  api.setPlaybackRate(1.5)
  api.setLyric('<0,100>Hello', '', '')
  assert.equal(lxInstances[0].rate, 1.5)
  api.setLyric('[00:00.00]Hello', '', '')
  assert.equal(lrcInstances[0].rate, 1.5)
})

test('LX lyric playback rate changes keep the current playback position', () => {
  let now = 1000
  const api = loadTs('src/plugins/lxLyricPlayer.ts', {}, {
    Date: { now: () => now },
    setTimeout,
    clearTimeout,
  })
  const player = new api.default({ offset: 0 })
  player.setLyric('[00:00.00]<0,1000>Hello')
  player.play(0)
  now = 2000
  player.setPlaybackRate(2)
  assert.equal(player._startTime, 1000)
  player.pause()
})

test('iOS Now Playing stop clears stale system metadata', async() => {
  const calls = []
  const api = loadTs('src/core/player/nowPlaying.ts', {
    '@/plugins/player': {
      getPosition: async() => 0,
      updateMetaData() {},
    },
    '@/store/player/state': {
      playMusicInfo: { musicInfo: { id: 'song' } },
      progress: { nowPlayTime: 0 },
    },
    '@/store/setting/state': {
      setting: { 'player.playbackRate': 1 },
    },
    '@/utils/nativeModules/nowPlaying': {
      async clearNowPlayingInfo() { calls.push('clear') },
      async pauseNowPlaying() { calls.push('pause') },
      async playNowPlaying() { calls.push('play') },
    },
  })

  await api.syncNowPlayingState('stop')
  assert.deepEqual(calls, ['clear'])
})
