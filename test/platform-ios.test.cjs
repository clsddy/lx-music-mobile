const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const test = require('node:test')
const ts = require('typescript')

const root = path.join(__dirname, '..')
const md5 = value => crypto.createHash('md5').update(value, 'utf8').digest('hex')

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

test('iOS file helpers preserve literal percent paths and safely decode file URLs', async() => {
  const seen = []
  const rnfs = {
    CachesDirectoryPath: '/cache',
    DocumentDirectoryPath: '/docs',
    async exists(filePath) {
      seen.push(filePath)
      return false
    },
  }
  const api = loadTs('src/utils/fs.ios.ts', {
    'react-native-fs': rnfs,
    'react-native': { NativeModules: {} },
    pako: { gzip() {}, ungzip() {} },
    '@/store/setting/state': { setting: { 'download.savePath': '' } },
  }, { Buffer })

  await api.existsFile('/tmp/100% Ready.mp3')
  await api.existsFile('/tmp/50%20Off.mp3')
  await api.existsFile('file:///tmp/50%25%20Off.mp3')
  await api.existsFile('file:///tmp/100% Ready.mp3')

  assert.deepEqual(seen, [
    '/tmp/100% Ready.mp3',
    '/tmp/50%20Off.mp3',
    '/tmp/50% Off.mp3',
    '/tmp/100% Ready.mp3',
  ])
})

test('iOS user API fallback hashes the original UTF-8 string', () => {
  const actions = []
  const api = loadTs('src/utils/nativeModules/userApiFallback.ts', {
    '@/utils/nativeModules/crypto': {
      aesEncryptSync() {},
      AES_MODE: {},
      rsaEncryptSync() {},
      RSA_PADDING: {},
    },
    'react-native-quick-md5': {
      stringMd5: value => md5(value),
    },
  }, { Buffer, setTimeout, clearTimeout })

  api.onFallbackScriptAction(event => actions.push(event))
  api.loadFallbackScript({
    id: 'md5-test',
    name: 'MD5 test',
    description: '',
    version: '1.0.0',
    author: '',
    homepage: '',
    script: `
      lx.send('inited', { sources: {} })
      lx.send('updateAlert', {
        log: lx.utils.crypto.md5('a b'),
        updateUrl: 'https://example.com',
      })
    `,
  })

  const alert = actions.find(event => event.action === 'showUpdateAlert')
  assert.ok(alert, JSON.stringify(actions))
  assert.equal(alert.data.log, md5('a b'))
})

test('native FLAC open failure resets native state and falls back to TrackPlayer', async() => {
  const runtime = {
    restorePlayInfo: null,
    playerTrackId: 'nativeflac://old',
    playerStatus: { ignoreTrackPlayerLifecycle: false },
  }
  const warnings = []
  let nativeResets = 0
  let fallbackLoads = 0

  const api = loadTs('src/plugins/player/engine/resourceLoader.ts', {
    'react-native-track-player': {
      async getCurrentTrack() { return null },
      async reset() {},
      async stop() {},
    },
    'react-native': { Platform: { OS: 'ios' } },
    '../nativeFlac': {
      shouldUseNativeFlacPlayer: async() => true,
      async startNativeFlacPlayback() { throw new Error('native open failed') },
      async resetNativeFlacPlayback() { nativeResets++ },
      getNativeFlacTrackId: () => '',
    },
    '../trackPlayerCore': {
      clearTracks() {},
      ensureCurrentTrackMetadata() {},
      formatMusicInfo: () => ({ name: 'Song', singer: 'Singer', pic: null }),
      getCurrentFullLyric: () => '',
      async loadTrackPlayerResource() {
        fallbackLoads++
        return { title: 'Song', artist: 'Singer', album: '', artwork: '', duration: 1, lyric: '' }
      },
    },
  }, {
    global: { lx: runtime },
    console: { warn(...args) { warnings.push(args) } },
  })

  await api.loadPlaybackResource({
    musicInfo: { id: 'song', source: 'kw', name: 'Song', singer: 'Singer', meta: {} },
    url: 'https://example.com/song.flac',
    time: 0,
    quality: 'flac',
  })

  assert.equal(fallbackLoads, 1)
  assert.equal(nativeResets, 1)
  assert.equal(runtime.playerTrackId, '')
  assert.equal(runtime.playerStatus.ignoreTrackPlayerLifecycle, false)
  assert.equal(warnings.length, 1)
})

test('native FLAC player remembers failed stream URLs and stops selecting them', async() => {
  const noop = async() => {}
  const api = loadTs('src/plugins/player/nativeFlac.ts', {
    'react-native': { Platform: { OS: 'ios' } },
    '@/store/setting/state': {
      setting: {
        'player.volume': 1,
        'player.playbackRate': 1,
        'player.playQuality': 'flac',
      },
    },
    '@/utils/nativeModules/streamingFlac': {
      getStreamingFlacBufferedPosition: async() => 0,
      getStreamingFlacDuration: async() => 0,
      getStreamingFlacPosition: async() => 0,
      getStreamingFlacState: async() => 'idle',
      isStreamingFlacSupported: true,
      onStreamingFlacEvent: () => () => {},
      async openStreamingFlac() { throw new Error('open failed') },
      pauseStreamingFlac: noop,
      resetStreamingFlac: noop,
      resumeStreamingFlac: noop,
      setStreamingFlacRate: noop,
      setStreamingFlacVolume: noop,
      seekStreamingFlac: async() => 0,
      stopStreamingFlac: noop,
    },
    '@/core/mediaLibrary': {
      async getMediaRepository() {
        return { async reserveNativeFlacCache() { return null } }
      },
    },
  })
  const musicInfo = { id: 'song', source: 'kw', name: 'Song', singer: 'Singer', meta: {} }
  const url = 'https://example.com/song.flac'

  assert.equal(await api.shouldUseNativeFlacPlayer(musicInfo, url, 'flac'), true)
  assert.equal(await api.shouldUseNativeFlacPlayer(musicInfo, 'file:///tmp/song.flac', 'flac'), false)
  await assert.rejects(api.startNativeFlacPlayback(musicInfo, url, 0, true, 'flac'), /open failed/)
  assert.equal(await api.shouldUseNativeFlacPlayer(musicInfo, url, 'flac'), false)
})

test('native FLAC tee commits only the single stream completed cache entry', async() => {
  const noop = async() => {}
  let eventListener = null
  let openArgs = null
  const committed = []
  let aborted = 0
  const abortOrder = []
  const config = {
    transferId: 'transfer-1',
    key: 'kw:song:flac',
    partPath: '/cache/lxmusic/online/aa/hash.flac.part',
    finalPath: '/cache/lxmusic/online/aa/hash.flac',
    maxBytes: 1024,
    extension: 'flac',
  }
  const api = loadTs('src/plugins/player/nativeFlac.ts', {
    'react-native': { Platform: { OS: 'ios' } },
    '@/store/setting/state': {
      setting: {
        'player.volume': 1,
        'player.playbackRate': 1,
        'player.playQuality': 'flac',
      },
    },
    '@/utils/nativeModules/streamingFlac': {
      getStreamingFlacBufferedPosition: async() => 0,
      getStreamingFlacDuration: async() => 0,
      getStreamingFlacPosition: async() => 0,
      getStreamingFlacState: async() => 'idle',
      isStreamingFlacSupported: true,
      onStreamingFlacEvent(listener) {
        eventListener = listener
        return () => {}
      },
      async openStreamingFlac(...args) {
        openArgs = args
      },
      pauseStreamingFlac: noop,
      resetStreamingFlac: noop,
      resumeStreamingFlac: noop,
      setStreamingFlacRate: noop,
      setStreamingFlacVolume: noop,
      seekStreamingFlac: async() => 0,
      async stopStreamingFlac() { abortOrder.push('native-stop') },
    },
    '@/core/mediaLibrary': {
      async getMediaRepository() {
        return {
          async reserveNativeFlacCache() {
            return {
              config,
              async commit(size) { committed.push(['commit', size]); return true },
              async abort() {
                aborted++
                abortOrder.push('reservation-release')
              },
            }
          },
        }
      },
    },
  })
  api.onNativeFlacPlayerEvent(() => {})
  const musicInfo = { id: 'song', source: 'kw', name: 'Song', singer: 'Singer', meta: {} }
  await api.startNativeFlacPlayback(musicInfo, 'https://example.com/song.flac', 0, true, 'flac')
  assert.deepEqual(openArgs[5], config)
  assert.equal(typeof eventListener, 'function')
  eventListener({ type: 'cache', transferId: config.transferId, key: config.key, status: 'completed', size: 321, path: config.finalPath })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(committed, [['commit', 321]])
  assert.equal(aborted, 0)

  await api.startNativeFlacPlayback(musicInfo, 'https://example.com/song.flac', 0, true, 'flac')
  eventListener({ type: 'cache', transferId: 'stale-transfer', key: config.key, status: 'completed', size: 1 })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(committed.length, 1)
  assert.equal(aborted, 0)
  eventListener({ type: 'cache', transferId: config.transferId, key: config.key, status: 'failed', reason: 'size_mismatch' })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(committed.length, 1)
  assert.equal(aborted, 1)

  await api.startNativeFlacPlayback(musicInfo, 'https://example.com/song.flac', 0, true, 'flac')
  abortOrder.length = 0
  await api.stopNativeFlacPlayback()
  assert.deepEqual(abortOrder, ['native-stop', 'reservation-release'])
})
