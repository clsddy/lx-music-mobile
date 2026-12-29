const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const test = require('node:test')
const ts = require('typescript')

const root = path.join(__dirname, '..')
const tick = () => new Promise(resolve => setImmediate(resolve))

const deferred = () => {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const loadPlayer = () => {
  const urlResolvers = []
  const resourceResolvers = []
  const urlCalls = []
  const resourceCalls = []
  const playerState = {
    playMusicInfo: { musicInfo: null },
    isPlay: false,
    progress: { nowPlayTime: 0 },
  }
  const settingState = {
    setting: { 'player.playQuality': 'flac' },
  }
  const backgroundTimer = {
    setTimeout() { return 1 },
    clearTimeout() {},
  }
  const mocks = {
    '@/plugins/player': {
      isInitialized: () => true,
      initial: async() => {},
      isEmpty: () => false,
      setPause: async() => {},
      setPlay: async() => {},
      setResource(musicInfo, url, time, quality) {
        resourceCalls.push({ musicInfo, url, time, quality })
        return resourceResolvers.shift().promise
      },
      setStop: async() => {},
      initTrackInfo: async() => {},
      getPosition: async() => 0,
    },
    '@/core/player/playStatus': { setStatusText() {} },
    '@/core/player/progress': { setProgress() {} },
    '@/store/player/state': { __esModule: true, default: playerState },
    '@/store/setting/state': { __esModule: true, default: settingState },
    '@/core/player/playInfo': {
      getList() {},
      setPlayMusicInfo() {},
      setMusicInfo() {},
      setPlayListId() {},
    },
    '@/core/player/playedList': {
      clearPlayedList() {},
      addPlayedList() {},
      removePlayedList() {},
    },
    '@/core/player/tempPlayList': {
      clearTempPlayeList() {},
      removeTempPlayList() {},
    },
    '@/core/music': {
      getMusicUrlInfo(args) {
        urlCalls.push(args)
        return urlResolvers.shift().promise
      },
      getPicPath: async() => '',
      getLyricInfo: async() => ({ lyric: '' }),
    },
    '@/core/music/utils': { getPlayQuality: () => 'flac' },
    '@/utils/message': { requestMsg: { cancelRequest: 'cancel', tooManyRequests: '429' } },
    '@/utils/common': { getRandom: () => 0 },
    './utils': { filterList: value => value },
    'react-native-background-timer': { __esModule: true, default: backgroundTimer },
    '@/utils/tools': {
      checkIgnoringBatteryOptimization() {},
      checkNotificationPermission() {},
      debounceBackgroundTimer: fn => fn,
    },
    '@/config/constant': { LIST_IDS: {} },
    '@/core/list': { addListMusics: async() => {}, removeListMusics: async() => {} },
    '@/core/dislikeList': { addDislikeInfo: async() => {} },
    './timeoutExit': { markTimeoutExitInteraction() {} },
  }
  const code = ts.transpileModule(fs.readFileSync(path.join(root, 'src/core/player/player.ts'), 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText
  const exports = {}
  const globals = {
    global: {
      lx: { isPlayedStop: false, gettingUrlId: '' },
      i18n: { t: key => key },
      app_event: { error() {}, pause() {}, stop() {}, picUpdated() {}, lyricUpdated() {} },
    },
    console: { log() {}, warn() {}, error() {} },
    setTimeout,
    clearTimeout,
  }
  vm.runInNewContext(code, {
    exports,
    module: { exports },
    require(name) {
      assert.ok(Object.prototype.hasOwnProperty.call(mocks, name), `Unexpected import: ${name}`)
      return mocks[name]
    },
    ...globals,
  }, { filename: 'player.ts' })
  return { api: exports, playerState, globals, urlResolvers, resourceResolvers, urlCalls, resourceCalls }
}

const createLease = (name, releases) => ({
  filePath: `/external/${name}.flac`,
  release() {
    releases.push(name)
  },
})

test('player keeps the active media lease until replacement succeeds and restores it on failure', async() => {
  const harness = loadPlayer()
  const song = { id: 'song', source: 'kw', name: 'Song', meta: { toggleMusicInfo: null } }
  harness.playerState.playMusicInfo.musicInfo = song
  harness.playerState.isPlay = false
  const releases = []

  const startReplacement = async(name) => {
    harness.globals.global.lx.gettingUrlId = `force-${name}`
    const url = deferred()
    const resource = deferred()
    const resourceCallCount = harness.resourceCalls.length
    harness.urlResolvers.push(url)
    harness.resourceResolvers.push(resource)
    harness.api.setMusicUrl(song, true)
    await tick()
    const lease = createLease(name, releases)
    url.resolve({ url: `file:///external/${name}.flac`, quality: 'flac', lease })
    await tick()
    assert.equal(harness.resourceCalls.length, resourceCallCount + 1)
    return { lease, resource }
  }

  const first = await startReplacement('first')
  first.resource.resolve(true)
  await tick()
  assert.equal(releases.includes('first'), false)
  first.lease.remoteKey = 'kw:song:flac'
  first.lease.remoteToken = 1

  const failed = await startReplacement('failed')
  assert.equal(harness.urlCalls.at(-1).replacingRemoteLease, first.lease)
  assert.equal(releases.includes('first'), false)
  failed.resource.resolve(false)
  await tick()
  assert.equal(releases.filter(name => name === 'failed').length, 1)
  assert.equal(releases.includes('first'), false)

  const replacement = await startReplacement('replacement')
  assert.equal(releases.includes('first'), false)
  replacement.resource.resolve(true)
  await tick()
  assert.equal(releases.filter(name => name === 'first').length, 1)
  assert.equal(releases.includes('replacement'), false)

  harness.globals.global.lx.gettingUrlId = 'force-error'
  const firstReject = deferred()
  const retryReject = deferred()
  harness.urlResolvers.push(firstReject, retryReject)
  harness.api.setMusicUrl(song, true)
  await tick()
  firstReject.reject(new Error('provider failed'))
  await tick()
  retryReject.reject(new Error('provider failed again'))
  await tick()
  assert.equal(releases.includes('replacement'), false)

  harness.api.releaseActiveMediaLease()
  assert.equal(releases.filter(name => name === 'replacement').length, 1)
})
