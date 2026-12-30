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
    setTimeout,
    clearTimeout,
  }, { filename })
  return exports
}

const loadMusicIndex = (lease, pendingLease = null) => {
  let localFallbackCalls = 0
  let manualResolveCalls = 0
  let pending = pendingLease
  const code = ts.transpileModule(fs.readFileSync(path.join(root, 'src/core/music/index.ts'), 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText
  const repo = {
    async resolveManualEntry(id) {
      manualResolveCalls++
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
    '@/core/player/manualLeaseHandoff': {
      takePendingManualLease() {
        const value = pending
        pending = null
        return value
      },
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
  return {
    exports,
    getLocalFallbackCalls: () => localFallbackCalls,
    getManualResolveCalls: () => manualResolveCalls,
  }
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

test('queued manual playback hands its active lease directly to the player', async() => {
  let released = 0
  const pendingLease = {
    filePath: '/external/lxmusic/Song.flac',
    quality: 'flac',
    release() { released++ },
  }
  const pending = loadMusicIndex(null, pendingLease)
  const result = await pending.exports.getMusicUrlInfo({ musicInfo: manualMusic, claimPlayback: true })
  assert.equal(result.lease, pendingLease)
  assert.equal(result.url, pendingLease.filePath)
  assert.equal(result.quality, 'flac')
  assert.equal(pending.getManualResolveCalls(), 0)
  assert.equal(pending.getLocalFallbackCalls(), 0)
  result.lease.release()
  assert.equal(released, 1)
})

test('download page tags manual local playback with its repository entry id', () => {
  const source = fs.readFileSync(path.join(root, 'src/screens/Home/Views/Download/index.js'), 'utf8')
  assert.match(source, /playManualEntry\(item\.manualEntryId\)/)
  assert.match(source, /download_currently_playing/)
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
  let attachedLease
  let attachedInfo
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
    './manualLeaseHandoff': {
      attachPendingManualLease(info, value) {
        attachedInfo = info
        attachedLease = value
      },
      cancelPendingManualLease() {},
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
  assert.equal(attachedInfo, queued.list[0].musicInfo)
  assert.equal(attachedLease, lease)
  assert.equal(leaseReleases, 0)
})

test('download manual playback releases its lease if queueing or startup fails', async() => {
  let released = 0
  let attachCalled = false
  let cancelCalled = false
  let attachedLease
  let failPlay = false
  const loader = () => loadModule('src/core/player/manualEntry.ts', {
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
    './tempPlayList': {
      addTempPlayList() {
        if (!failPlay) throw new Error('queue failed')
      },
    },
    './player': {
      playNext: async() => {
        if (failPlay) throw new Error('start failed')
      },
    },
    './manualLeaseHandoff': {
      attachPendingManualLease(info, lease) {
        attachCalled = true
        assert.equal(lease.filePath, '/external/Song.mp3')
        attachedLease = lease
        assert.ok(info)
      },
      cancelPendingManualLease(info) {
        cancelCalled = true
        assert.ok(info)
        attachedLease.release()
      },
    },
  })
  const queueFailure = loader()
  await assert.rejects(() => queueFailure.playManualEntry('manual-song'), /queue failed/)
  assert.equal(released, 1)
  assert.equal(attachCalled, false)

  released = 0
  failPlay = true
  const startFailure = loader()
  const result = await startFailure.playManualEntry('manual-song')
  assert.equal(result.ok, false)
  assert.equal(attachCalled, true)
  assert.equal(cancelCalled, true)
  assert.equal(released, 1)
})

test('manual lease handoff protects deletion until player takeover and times out if unused', async() => {
  const handoff = loadModule('src/core/player/manualLeaseHandoff.ts', {})
  let releases = 0
  const makeLease = () => ({
    filePath: '/external/Song.mp3',
    quality: '320k',
    release() { releases++ },
  })
  const musicInfo = {}
  const lease = makeLease()
  handoff.attachPendingManualLease(musicInfo, lease, 50)
  assert.equal(releases, 0)
  assert.equal(handoff.takePendingManualLease(musicInfo), lease)
  assert.equal(releases, 0)
  lease.release()
  assert.equal(releases, 1)

  const abandonedInfo = {}
  handoff.attachPendingManualLease(abandonedInfo, makeLease(), 10)
  await new Promise(resolve => setTimeout(resolve, 25))
  assert.equal(releases, 2)
  assert.equal(handoff.takePendingManualLease(abandonedInfo), null)
})
