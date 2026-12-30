const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const test = require('node:test')
const ts = require('typescript')

const root = path.join(__dirname, '..')

const loadModule = (relativePath, mocks) => {
  const filename = path.join(root, relativePath)
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText
  const exports = {}
  vm.runInNewContext(code, {
    exports,
    module: { exports },
    require(name) {
      assert.ok(Object.prototype.hasOwnProperty.call(mocks, name), `Unexpected import: ${name}`)
      return mocks[name]
    },
  }, { filename })
  return exports
}

const loadMusicIndex = (lease) => {
  let localFallbackCalls = 0
  const code = ts.transpileModule(fs.readFileSync(path.join(root, 'src/core/music/index.ts'), 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText
  const repo = {
    async resolveManualEntry(id) {
      return id === 'manual:kw:42:flac' ? lease : null
    },
    async resolveLocalPath() {
      throw new Error('resolveLocalPath should not run for a manual entry')
    },
    async resolveOnline() {
      return null
    },
  }
  const mocks = {
    './online': {
      getMusicUrlInfo: async() => { throw new Error('online fallback should not run') },
      getPicUrl: async() => '',
      getLyricInfo: async() => ({ lyric: '' }),
    },
    './download': {
      getMusicUrlInfo: async() => { throw new Error('download fallback should not run') },
      getPicUrl: async() => '',
      getLyricInfo: async() => ({ lyric: '' }),
    },
    './local': {
      getMusicUrlInfo: async() => {
        localFallbackCalls++
        return { url: 'file:///raw/local.flac', quality: null }
      },
      getPicUrl: async() => '',
      getLyricInfo: async() => ({ lyric: '' }),
    },
    './utils': { getPlayQuality: () => 'flac' },
    '@/store/setting/state': {
      __esModule: true,
      default: { setting: { 'player.playQuality': 'flac' } },
    },
    '@/core/mediaLibrary/runtime': {
      async getMediaRepository() { return repo },
    },
  }
  const exports = {}
  vm.runInNewContext(code, {
    exports,
    module: { exports },
    require(name) {
      assert.ok(Object.prototype.hasOwnProperty.call(mocks, name), `Unexpected import: ${name}`)
      return mocks[name]
    },
  }, { filename: 'src/core/music/index.ts' })
  return { exports, getLocalFallbackCalls: () => localFallbackCalls }
}

const manualMusic = {
  source: 'local',
  id: 'manual-song',
  name: 'Song',
  singer: 'Singer',
  interval: null,
  meta: {
    filePath: '/external/lxmusic/Song.flac',
    songId: 'manual-song',
    picUrl: '',
    ext: 'flac',
    manualEntryId: 'manual:kw:42:flac',
  },
}

test('manual-entry local playback never falls back to an unchecked raw external path', async() => {
  const missing = loadMusicIndex(null)
  await assert.rejects(
    missing.exports.getMusicUrlInfo({ musicInfo: manualMusic, claimPlayback: true }),
    /Manual media is unavailable/,
  )
  assert.equal(missing.getLocalFallbackCalls(), 0)

  let released = 0
  const lease = {
    filePath: '/external/lxmusic/Song.flac',
    quality: 'flac',
    release() { released++ },
  }
  const available = loadMusicIndex(lease)
  const result = await available.exports.getMusicUrlInfo({ musicInfo: manualMusic, claimPlayback: true })
  assert.equal(result.url, lease.filePath)
  assert.equal(result.lease, lease)
  assert.equal(available.getLocalFallbackCalls(), 0)
  result.lease.release()
  assert.equal(released, 1)
})

test('download page tags manual local playback with its repository entry id', () => {
  const source = fs.readFileSync(path.join(root, 'src/screens/Home/Views/Download/index.js'), 'utf8')
  assert.match(source, /playManualEntry\(item\.manualEntryId\)/)
  assert.doesNotMatch(source, /addTempPlayList|playNext\(/)
})

test('optional temp-list autoplay prevents a second playNext while preserving existing callers', () => {
  const calls = []
  const playerState = { playMusicInfo: { musicInfo: null } }
  const { addTempPlayList } = loadModule('src/core/player/tempPlayList.ts', {
    '@/store/player/action': {
      __esModule: true,
      default: { addTempPlayList: list => { calls.push(['add', list]) } },
    },
    '@/store/player/state': { __esModule: true, default: playerState },
    './player': { playNext: async() => { calls.push(['play']) } },
  })

  addTempPlayList([{ listId: 'later', musicInfo: { id: 'a' } }], false)
  assert.equal(calls.filter(([type]) => type === 'play').length, 0)

  addTempPlayList([{ listId: 'later', musicInfo: { id: 'b' } }])
  assert.equal(calls.filter(([type]) => type === 'play').length, 1)

  playerState.playMusicInfo.musicInfo = { id: 'current' }
  addTempPlayList([{ listId: 'later', musicInfo: { id: 'c' } }])
  assert.equal(calls.filter(([type]) => type === 'play').length, 1)
  assert.equal(calls.filter(([type]) => type === 'add').length, 3)
})

test('download manual playback validates the lease and starts exactly one playNext without auto-start', async() => {
  let leaseReleases = 0
  let playCalls = 0
  let queued
  let lease = {
    filePath: '/external/lxmusic/Song.flac',
    release() { leaseReleases++ },
  }
  const manual = {
    getEntryById(id) {
      return id === 'manual-song'
        ? {
            id,
            name: 'Song',
            singer: 'Singer',
            albumName: 'Album',
            ext: 'flac',
          }
        : null
    },
    async acquireEntryLease(id) {
      return id === 'manual-song' ? lease : null
    },
  }
  const { playManualEntry } = loadModule('src/core/player/manualEntry.ts', {
    '@/config/constant': { LIST_IDS: { PLAY_LATER: 'play_later' } },
    '@/core/mediaLibrary': { getManualLibrary: async() => manual },
    './tempPlayList': {
      addTempPlayList(list, autoPlay) {
        queued = { list, autoPlay }
      },
    },
    './player': {
      playNext: async() => { playCalls++ },
    },
  })

  const missing = await playManualEntry('missing')
  assert.equal(missing.ok, false)
  assert.equal(missing.reason, 'missing')
  lease = null
  const unavailable = await playManualEntry('manual-song')
  assert.equal(unavailable.ok, false)
  assert.equal(unavailable.reason, 'unavailable')
  assert.equal(playCalls, 0)

  lease = {
    filePath: '/external/lxmusic/Song.flac',
    release() { leaseReleases++ },
  }
  const result = await playManualEntry('manual-song')
  assert.equal(result.ok, true)
  assert.equal(playCalls, 1)
  assert.equal(queued.autoPlay, false)
  assert.equal(queued.list.length, 1)
  assert.equal(queued.list[0].listId, 'play_later')
  assert.equal(queued.list[0].isTop, true)
  assert.equal(queued.list[0].musicInfo.meta.manualEntryId, 'manual-song')
  assert.equal(queued.list[0].musicInfo.source, 'local')
  assert.equal(leaseReleases, 1)
})

test('download manual playback releases a held lease if queueing fails', async() => {
  let released = 0
  const { playManualEntry } = loadModule('src/core/player/manualEntry.ts', {
    '@/config/constant': { LIST_IDS: { PLAY_LATER: 'play_later' } },
    '@/core/mediaLibrary': {
      getManualLibrary: async() => ({
        getEntryById: () => ({ id: 'manual-song', name: 'Song', singer: '', albumName: '', ext: 'mp3' }),
        acquireEntryLease: async() => ({
          filePath: '/external/Song.mp3',
          release() { released++ },
        }),
      }),
    },
    './tempPlayList': { addTempPlayList() { throw new Error('queue failed') } },
    './player': { playNext: async() => {} },
  })
  await assert.rejects(() => playManualEntry('manual-song'), /queue failed/)
  assert.equal(released, 1)
})
