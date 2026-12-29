const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const test = require('node:test')
const ts = require('typescript')

const root = path.join(__dirname, '..')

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
  assert.match(source, /manualEntryId:\s*entry\.id/)
})
