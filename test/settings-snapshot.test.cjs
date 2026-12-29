const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const test = require('node:test')
const ts = require('typescript')

const root = path.join(__dirname, '..')

function createLoader(overrides = {}, globals = {}) {
  const cache = new Map()
  const globalValues = {
    lx: { qualityList: {}, fontSize: 1 },
    i18n: { availableLocales: ['zh_cn', 'zh_tw', 'en_us'], t: value => value },
    ...globals,
  }
  const loadAbsolute = filePath => {
    const candidates = [filePath, `${filePath}.ts`, path.join(filePath, 'index.ts'), path.join(filePath, 'index.js')]
    const resolvedPath = candidates.find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile())
    assert.ok(resolvedPath, `Cannot resolve ${filePath}`)
    if (cache.has(resolvedPath)) return cache.get(resolvedPath)
    if (cache.has(filePath)) return cache.get(filePath)
    const code = ts.transpileModule(fs.readFileSync(resolvedPath, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText
    const exports = {}
    cache.set(filePath, exports)
    cache.set(resolvedPath, exports)
    const localRequire = request => {
      if (Object.prototype.hasOwnProperty.call(overrides, request)) return overrides[request]
      if (request === '@/utils') return { compareVer: () => 0 }
      if (request.startsWith('@/')) return loadAbsolute(path.join(root, 'src', request.slice(2)))
      if (request.startsWith('.')) return loadAbsolute(path.resolve(path.dirname(resolvedPath), request))
      throw new Error(`Unexpected import: ${request} from ${resolvedPath}`)
    }
    vm.runInNewContext(code, {
      exports,
      module: { exports },
      require: localRequire,
      console,
      Buffer,
      setTimeout,
      clearTimeout,
      ...globalValues,
      global: globalValues,
    }, { filename: resolvedPath })
    return exports
  }
  return {
    load(relativePath) {
      return loadAbsolute(path.join(root, relativePath))
    },
  }
}

const makeAccess = (files = new Map()) => {
  const writes = []
  const reads = []
  return {
    files,
    writes,
    reads,
    async readText(name) {
      reads.push(name)
      const value = files.get(name)
      return value == null ? null : Buffer.from(value).toString('utf8')
    },
    async stat(name) {
      const value = files.get(name)
      if (value == null) return null
      return {
        name,
        path: name,
        size: Buffer.from(value).length,
        isFile: true,
        isDirectory: false,
        mtime: 0,
        classification: 'local',
      }
    },
    async writeTextAtomic(name, value) {
      files.set(name, Uint8Array.from(Buffer.from(value)))
      writes.push([name, value])
    },
    async release() {},
  }
}

const createApplyHarness = (failureStage = null, options = {}) => {
  const defaults = createLoader().load('src/config/defaultSetting.ts').default
  const initialSetting = {
    ...defaults,
    'common.langId': 'zh_cn',
    'theme.id': 'green',
    'player.volume': 0.4,
    'download.quality': '320k',
  }
  const settingState = { setting: { ...initialSetting } }
  const commonState = { fontSize: 0.9 }
  const globalLx = { qualityList: {}, fontSize: 0.9 }
  const i18n = {
    locale: 'zh_cn',
    availableLocales: ['zh_cn', 'zh_tw', 'en_us'],
    t: value => value,
  }
  const saves = []
  const savedFonts = []
  const languages = []
  const themes = []
  const updates = []
  let fresh = options.initialFresh !== false
  let readyCalls = 0
  let updateCalls = 0
  let saveDataCalls = 0
  let saveFontCalls = 0
  let fontActionCalls = 0
  let getThemeCalls = 0
  let languageCalls = 0
  let themeSetCalls = 0
  let releaseSaveData = null
  let markSaveDataStarted
  const saveDataStarted = new Promise(resolve => { markSaveDataStarted = resolve })

  const loader = createLoader({
    '@/config/constant': {
      storageDataPrefix: {
        setting: '@setting_v1',
        settingsProfileReady: '@settings_profile_ready_v1',
      },
    },
    '@/config/setting': {
      isSettingProfileFresh: () => fresh,
      markSettingProfileReady: async() => {
        readyCalls++
        fresh = false
      },
    },
    '@/plugins/storage': {
      saveData: async(key, value) => {
        saves.push({ key, value: { ...value } })
        saveDataCalls++
        if (options.deferFirstSave && saveDataCalls === 1) {
          markSaveDataStarted()
          await new Promise(resolve => { releaseSaveData = resolve })
        }
        if (failureStage === 'saveData' && saveDataCalls === 1) throw new Error('saveData failed')
        if (failureStage === 'rollbackFailures' && saveDataCalls === 2) throw new Error('rollback saveData failed')
      },
    },
    '@/store/setting/action': {
      __esModule: true,
      default: {
        updateSetting(partial) {
          updateCalls++
          updates.push({ ...partial })
          settingState.setting = { ...settingState.setting, ...partial }
          if (failureStage === 'updateSetting' && updateCalls === 1) throw new Error('updateSetting failed')
        },
      },
    },
    '@/store/setting/state': settingState,
    '@/store/common/state': commonState,
    '@/store/common/action': {
      __esModule: true,
      default: {
        setFontSize(size) {
          fontActionCalls++
          commonState.fontSize = size
          if (failureStage === 'setFontSize' && fontActionCalls === 1) throw new Error('setFontSize failed')
        },
      },
    },
    '@/store/theme/action': {
      __esModule: true,
      default: {
        setTheme(theme) {
          themeSetCalls++
          themes.push(theme.id)
          if ((failureStage === 'setTheme' || failureStage === 'rollbackFailures') && themeSetCalls === 1) {
            throw new Error('setTheme failed')
          }
          if (failureStage === 'rollbackFailures' && themeSetCalls === 2) throw new Error('rollback setTheme failed')
        },
      },
    },
    '@/theme/themes': {
      getAllThemes: async() => ({
        themes: [{ id: 'green' }, { id: 'blue' }],
        userThemes: [],
      }),
      getThemeForSetting: async setting => {
        getThemeCalls++
        if (failureStage === 'getTheme' && getThemeCalls === 2) throw new Error('getTheme failed')
        return { id: setting['theme.id'] }
      },
    },
    '@/lang/i18n': {
      setLanguage(locale) {
        languageCalls++
        languages.push(locale)
        i18n.locale = locale
        if (failureStage === 'setLanguage' && languageCalls === 1) throw new Error('setLanguage failed')
      },
    },
    '@/utils/data': {
      getUserApiList: async() => [],
      saveFontSize: async size => {
        saveFontCalls++
        savedFonts.push(size)
        if (failureStage === 'saveFontSize' && saveFontCalls === 1) throw new Error('saveFontSize failed')
        if (failureStage === 'rollbackFailures' && saveFontCalls === 2) throw new Error('rollback saveFontSize failed')
      },
    },
    '@/utils/nativeModules/documentFolder': { createDocumentFolderBackend: () => options.backend ?? null },
  }, { lx: globalLx, i18n })

  const snapshot = {
    settingVersion: defaults.version,
    updatedAt: 1,
    preferences: {
      'common.langId': 'en_us',
      'theme.id': 'blue',
      'player.volume': 0.8,
      'download.quality': 'flac',
    },
    fontSize: 1.2,
    activeSource: null,
  }

  return {
    loader,
    snapshot,
    initialSetting,
    settingState,
    commonState,
    globalLx,
    i18n,
    saves,
    savedFonts,
    languages,
    themes,
    updates,
    saveDataStarted,
    releaseSaveData: () => { releaseSaveData?.() },
    userUpdateSetting(partial) {
      settingState.setting = { ...settingState.setting, ...partial }
    },
    userSetFontSize(size) {
      commonState.fontSize = size
    },
    get readyCalls() { return readyCalls },
    get fresh() { return fresh },
  }
}

test('settings snapshot whitelists portable preferences, excludes secrets and device paths, and validates input', () => {
  const loader = createLoader()
  const defaults = loader.load('src/config/defaultSetting.ts').default
  const {
    createSettingsSnapshot,
    parseSettingsSnapshot,
    SETTINGS_SNAPSHOT_SCHEMA_VERSION,
    SETTINGS_SNAPSHOT_PATH,
  } = loader.load('src/core/settingsSnapshot.ts')
  assert.equal(SETTINGS_SNAPSHOT_PATH, '.lxmusic/settings-v1.json')
  assert.equal(SETTINGS_SNAPSHOT_SCHEMA_VERSION, 1)
  const setting = {
    ...defaults,
    'common.isAgreePact': true,
    'common.apiSource': 'user_api_abc',
    'common.langId': 'zh_cn',
    'theme.id': 'green',
    'player.volume': 0.6,
    'player.playQuality': 'flac',
    'player.timeoutExit': '10',
    'player.soundEffect.convolution.fileName': '/private/impulse.wav',
    'download.savePath': '/private/download',
    'onlineCache.limitMiB': 2048,
    'sync.enable': true,
  }
  const snapshot = createSettingsSnapshot({
    setting,
    fontSize: 1.2,
    activeSource: { kind: 'user_api', name: 'fish_music', sourceHash: '0324d943' },
    now: 123,
  })
  assert.equal(snapshot.schemaVersion, 1)
  assert.equal(snapshot.updatedAt, 123)
  assert.equal(snapshot.ui.fontSize, 1.2)
  assert.equal(snapshot.activeSource.kind, 'user_api')
  assert.equal(snapshot.activeSource.name, 'fish_music')
  assert.equal(snapshot.activeSource.sourceHash, '0324d943')
  assert.equal(snapshot.preferences['common.langId'], 'zh_cn')
  assert.equal(snapshot.preferences['player.playQuality'], 'flac')
  assert.equal(snapshot.preferences['onlineCache.limitMiB'], 2048)
  for (const key of [
    'version',
    'common.isAgreePact',
    'common.apiSource',
    'download.savePath',
    'sync.enable',
    'player.timeoutExit',
    'player.soundEffect.convolution.fileName',
    'desktopLyric.position.x',
    'desktopLyric.position.y',
  ]) {
    assert.equal(Object.prototype.hasOwnProperty.call(snapshot.preferences, key), false, key)
  }

  const parsed = parseSettingsSnapshot(JSON.stringify(snapshot))
  assert.equal(parsed.preferences['common.langId'], 'zh_cn')
  assert.equal(parsed.preferences['player.volume'], 0.6)
  assert.equal(parsed.fontSize, 1.2)
  assert.equal(parsed.activeSource.kind, 'user_api')
  assert.equal(parsed.activeSource.name, 'fish_music')
  assert.equal(parsed.activeSource.sourceHash, '0324d943')
  assert.equal(parseSettingsSnapshot('{broken'), null)
  assert.equal(parseSettingsSnapshot('{"schemaVersion":2,"preferences":{}}'), null)
  const nested = parseSettingsSnapshot(`{"schemaVersion":1,"preferences":{"common":{"deep":true}}}`)
  assert.deepEqual(Object.keys(nested.preferences), [])
  const unsafe = parseSettingsSnapshot(JSON.stringify({
    schemaVersion: 1,
    settingVersion: defaults.version,
    updatedAt: 1,
    preferences: {
      'common.shareType': 'invalid',
      'player.volume': 9,
      'player.playbackRate': 10,
      'player.cacheSize': 'not-a-number',
      'common.langId': 42,
      'playDetail.vertical.style.lrcFontSize': 1e300,
      'desktopLyric.style.opacity': -999,
      'desktopLyric.position.x': 99999,
      'theme.lightId': 'bad theme id!',
      'download.fileName': '../bad',
      'download.savePath': '/private',
      'sync.enable': true,
      'theme.id': 'green',
    },
    ui: { fontSize: 5 },
    activeSource: { kind: 'builtin', id: '' },
  }))
  assert.deepEqual(Object.keys(unsafe.preferences), ['theme.id'])
  assert.equal(unsafe.preferences['theme.id'], 'green')
  assert.equal(unsafe.fontSize, 1)
  assert.equal(unsafe.activeSource, null)
  assert.equal(parseSettingsSnapshot(' '.repeat(300 * 1024)), null)
  const multibyte = JSON.stringify({
    schemaVersion: 1,
    settingVersion: defaults.version,
    updatedAt: 1,
    preferences: {},
    padding: '你'.repeat(90000),
  })
  assert.ok(multibyte.length < 256 * 1024)
  assert.ok(Buffer.byteLength(multibyte, 'utf8') > 256 * 1024)
  assert.equal(parseSettingsSnapshot(multibyte), null)

  const invalidNumbers = Object.fromEntries(
    Object.entries(defaults)
      .filter(([, value]) => typeof value === 'number')
      .map(([key]) => [key, 1e300]),
  )
  assert.deepEqual(Object.keys(parseSettingsSnapshot(JSON.stringify({
    schemaVersion: 1,
    settingVersion: defaults.version,
    updatedAt: 1,
    preferences: invalidNumbers,
    ui: { fontSize: 1 },
  })).preferences), [])

  const invalidStrings = Object.fromEntries(
    Object.entries(defaults)
      .filter(([, value]) => typeof value === 'string')
      .map(([key]) => [key, '\u0000invalid']),
  )
  assert.deepEqual(Object.keys(parseSettingsSnapshot(JSON.stringify({
    schemaVersion: 1,
    settingVersion: defaults.version,
    updatedAt: 1,
    preferences: invalidStrings,
    ui: { fontSize: 1 },
  })).preferences), [])
})

test('settings snapshot migrates older setting versions and rejects oversized files', () => {
  const loader = createLoader()
  const defaults = loader.load('src/config/defaultSetting.ts').default
  const { parseSettingsSnapshot } = loader.load('src/core/settingsSnapshot.ts')
  const parsed = parseSettingsSnapshot(JSON.stringify({
    schemaVersion: 1,
    settingVersion: '2.0',
    updatedAt: 1,
    preferences: {
      'player.isEnableAudioOffload': true,
      'player.playQuality': 'flac',
    },
    ui: { fontSize: 1 },
    activeSource: { kind: 'builtin', id: 'kw' },
  }))
  assert.equal(parsed.preferences['player.isEnableAudioOffload'], false)
  assert.equal(parsed.preferences['player.playQuality'], 'flac')
  assert.equal(parsed.activeSource.id, 'kw')
  assert.equal(parseSettingsSnapshot(JSON.stringify({
    schemaVersion: 1,
    settingVersion: defaults.version,
    preferences: {},
    padding: 'x'.repeat(300 * 1024),
  })), null)
})

test('first external access restores settings after sources and writes a normalized snapshot', async() => {
  const defaults = createLoader().load('src/config/defaultSetting.ts').default
  const { createSettingsSnapshot, parseSettingsSnapshot, SETTINGS_SNAPSHOT_PATH } = createLoader().load('src/core/settingsSnapshot.ts')
  const files = new Map()
  const access = makeAccess(files)
  const initialSnapshot = createSettingsSnapshot({
    setting: {
      ...defaults,
      'common.langId': 'zh_cn',
      'theme.id': 'green',
      'player.playQuality': 'flac',
      'onlineCache.limitMiB': 2048,
      'player.volume': 0.6,
    },
    fontSize: 1.2,
    activeSource: { kind: 'user_api', name: 'fish_music', sourceHash: '0324d943' },
    now: 10,
  })
  files.set(SETTINGS_SNAPSHOT_PATH, Buffer.from(JSON.stringify(initialSnapshot)))

  let fresh = true
  let readyCalls = 0
  const saver = []
  const settingState = { setting: { ...defaults } }
  const commonState = { fontSize: 1 }
  const savedFont = []
  const languages = []
  const themes = []
  const globalLx = { qualityList: {}, fontSize: 1 }
  let savedSetting
  const userApis = [{ id: 'user_api_imported', name: 'fish_music', sourceHash: '0324d943' }]
  const loader = createLoader({
    '@/config/constant': {
      storageDataPrefix: {
        setting: '@setting_v1',
        settingsProfileReady: '@settings_profile_ready_v1',
      },
    },
    '@/config/setting': {
      isSettingProfileFresh: () => fresh,
      markSettingProfileReady: async() => {
        readyCalls++
        fresh = false
      },
    },
    '@/plugins/storage': {
      saveData: async(key, value) => { saver.push([key, value]) },
    },
    '@/store/setting/action': {
      __esModule: true,
      default: {
        updateSetting(partial) {
          savedSetting = partial
          settingState.setting = { ...settingState.setting, ...partial }
        },
      },
    },
    '@/store/setting/state': settingState,
    '@/store/common/state': commonState,
    '@/store/common/action': {
      __esModule: true,
      default: {
        setFontSize(size) { commonState.fontSize = size },
      },
    },
    '@/store/theme/action': {
      __esModule: true,
      default: { setTheme(theme) { themes.push(theme.id) } },
    },
    '@/theme/themes': {
      getAllThemes: async() => ({
        themes: [{ id: 'green' }, { id: 'restored-theme' }],
        userThemes: [],
      }),
      getThemeForSetting: async setting => ({ id: setting['theme.id'] }),
    },
    '@/lang/i18n': { setLanguage: lang => { languages.push(lang) } },
    '@/utils/data': {
      getUserApiList: async() => userApis,
      saveFontSize: async size => { savedFont.push(size) },
    },
    '@/utils/nativeModules/documentFolder': { createDocumentFolderBackend: () => null },
  }, {
    lx: globalLx,
    i18n: { availableLocales: ['zh_cn', 'zh_tw', 'en_us'] },
  })
  const { syncExternalSettingsFromAccess } = loader.load('src/core/settingsSync.ts')
  const result = await syncExternalSettingsFromAccess(access)
  assert.equal(result.restored, true)
  assert.equal(result.activeSourceId, 'user_api_imported')
  assert.equal(readyCalls, 1)
  assert.equal(savedSetting['common.apiSource'], 'user_api_imported')
  assert.equal(savedSetting['player.playQuality'], 'flac')
  assert.equal(savedSetting['onlineCache.limitMiB'], 2048)
  assert.equal(settingState.setting['theme.id'], 'green')
  assert.equal(settingState.setting['common.langId'], 'zh_cn')
  assert.deepEqual(savedFont, [1.2])
  assert.deepEqual(languages, ['zh_cn'])
  assert.deepEqual(themes, ['green'])
  assert.equal(globalLx.fontSize, 1.2)
  const saved = saver.find(([key]) => key === '@setting_v1')
  assert.equal(saved[1]['player.volume'], 0.6)

  const written = parseSettingsSnapshot(Buffer.from(files.get(SETTINGS_SNAPSHOT_PATH)).toString('utf8'))
  assert.equal(written.preferences['player.playQuality'], 'flac')
  assert.equal(written.preferences['common.apiSource'], undefined)
  assert.equal(written.activeSource.kind, 'user_api')
  assert.equal(written.activeSource.name, 'fish_music')
  assert.equal(written.activeSource.sourceHash, '0324d943')
})

test('corrupt external snapshot is ignored without blocking profile readiness and writes a fresh snapshot', async() => {
  const defaults = createLoader().load('src/config/defaultSetting.ts').default
  const { parseSettingsSnapshot } = createLoader().load('src/core/settingsSnapshot.ts')
  const files = new Map([['.lxmusic/settings-v1.json', Buffer.from('{broken')]])
  const access = makeAccess(files)
  let fresh = true
  let readyCalls = 0
  const loader = createLoader({
    '@/config/constant': {
      storageDataPrefix: {
        setting: '@setting_v1',
        settingsProfileReady: '@settings_profile_ready_v1',
      },
    },
    '@/config/setting': {
      isSettingProfileFresh: () => fresh,
      markSettingProfileReady: async() => { readyCalls++; fresh = false },
    },
    '@/plugins/storage': { saveData: async() => {} },
    '@/store/setting/action': { __esModule: true, default: { updateSetting() {} } },
    '@/store/setting/state': { setting: { ...defaults } },
    '@/store/common/state': { fontSize: 1 },
    '@/store/common/action': { __esModule: true, default: { setFontSize() {} } },
    '@/store/theme/action': { __esModule: true, default: { setTheme() {} } },
    '@/theme/themes': {
      getAllThemes: async() => ({ themes: [{ id: 'green' }], userThemes: [] }),
      getThemeForSetting: async() => ({ id: 'green' }),
    },
    '@/lang/i18n': { setLanguage() {} },
    '@/utils/data': { getUserApiList: async() => [], saveFontSize: async() => {} },
    '@/utils/nativeModules/documentFolder': { createDocumentFolderBackend: () => null },
  })
  const { syncExternalSettingsFromAccess } = loader.load('src/core/settingsSync.ts')
  const result = await syncExternalSettingsFromAccess(access)
  assert.equal(result.restored, false)
  assert.equal(result.activeSourceId, null)
  assert.equal(readyCalls, 1)
  const written = parseSettingsSnapshot(Buffer.from(files.get('.lxmusic/settings-v1.json')).toString('utf8'))
  assert.ok(written)
  assert.equal(written.preferences['theme.id'], 'green')
})

test('oversized external snapshot is rejected from stat before reading its contents', async() => {
  const defaults = createLoader().load('src/config/defaultSetting.ts').default
  const { parseSettingsSnapshot, SETTINGS_SNAPSHOT_PATH } = createLoader().load('src/core/settingsSnapshot.ts')
  const oversized = Buffer.from(JSON.stringify({
    schemaVersion: 1,
    settingVersion: defaults.version,
    updatedAt: 1,
    preferences: {},
    padding: '你'.repeat(90000),
  }))
  const access = makeAccess(new Map([[SETTINGS_SNAPSHOT_PATH, oversized]]))
  let readyCalls = 0
  const loader = createLoader({
    '@/config/constant': {
      storageDataPrefix: {
        setting: '@setting_v1',
        settingsProfileReady: '@settings_profile_ready_v1',
      },
    },
    '@/config/setting': {
      isSettingProfileFresh: () => true,
      markSettingProfileReady: async() => { readyCalls++ },
    },
    '@/plugins/storage': { saveData: async() => {} },
    '@/store/setting/action': { __esModule: true, default: { updateSetting() {} } },
    '@/store/setting/state': { setting: { ...defaults } },
    '@/store/common/state': { fontSize: 1 },
    '@/store/common/action': { __esModule: true, default: { setFontSize() {} } },
    '@/store/theme/action': { __esModule: true, default: { setTheme() {} } },
    '@/theme/themes': {
      getAllThemes: async() => ({ themes: [{ id: 'green' }], userThemes: [] }),
      getThemeForSetting: async() => ({ id: 'green' }),
    },
    '@/lang/i18n': { setLanguage() {} },
    '@/utils/data': { getUserApiList: async() => [], saveFontSize: async() => {} },
    '@/utils/nativeModules/documentFolder': { createDocumentFolderBackend: () => null },
  })
  const { syncExternalSettingsFromAccess } = loader.load('src/core/settingsSync.ts')
  const result = await syncExternalSettingsFromAccess(access)
  assert.equal(result.restored, false)
  assert.equal(readyCalls, 1)
  assert.deepEqual(access.reads, [])
  assert.ok(access.writes.some(([name]) => name === SETTINGS_SNAPSHOT_PATH))
  const written = parseSettingsSnapshot(Buffer.from(access.files.get(SETTINGS_SNAPSHOT_PATH)).toString('utf8'))
  assert.equal(written.preferences['theme.id'], 'green')
})

test('settings snapshot application rolls back settings, storage, font, language, and theme at every failure stage', async() => {
  const expectedErrors = {
    rollbackFailures: /setTheme failed/,
  }
  for (const stage of [
    'updateSetting',
    'saveData',
    'saveFontSize',
    'setFontSize',
    'getTheme',
    'setLanguage',
    'setTheme',
    'rollbackFailures',
  ]) {
    const harness = createApplyHarness(stage)
    const { applySettingsSnapshot } = harness.loader.load('src/core/settingsSync.ts')
    await assert.rejects(
      () => applySettingsSnapshot(harness.snapshot),
      expectedErrors[stage] ?? new RegExp(`${stage} failed`),
      stage,
    )
    assert.equal(harness.settingState.setting['player.volume'], 0.4, stage)
    assert.equal(harness.settingState.setting['common.langId'], 'zh_cn', stage)
    assert.equal(harness.settingState.setting['theme.id'], 'green', stage)
    assert.equal(harness.commonState.fontSize, 0.9, stage)
    assert.equal(harness.globalLx.fontSize, 0.9, stage)
    assert.equal(harness.i18n.locale, 'zh_cn', stage)
    if (stage === 'getTheme') {
      assert.equal(harness.saves.length, 0, stage)
      assert.equal(harness.savedFonts.length, 0, stage)
      assert.equal(harness.themes.length, 0, stage)
      assert.equal(harness.updates.length, 0, stage)
    } else if (stage === 'saveData') {
      assert.equal(harness.saves.at(-1).value['player.volume'], 0.4, stage)
      assert.equal(harness.savedFonts.at(-1), 0.9, stage)
      assert.equal(harness.themes.length, 0, stage)
      assert.equal(harness.updates.length, 0, stage)
    } else if (stage === 'saveFontSize') {
      assert.equal(harness.saves.at(-1).value['player.volume'], 0.4, stage)
      assert.equal(harness.savedFonts.at(-1), 0.9, stage)
      assert.equal(harness.themes.length, 0, stage)
      assert.equal(harness.updates.length, 0, stage)
    } else {
      assert.equal(harness.saves.at(-1).value['player.volume'], 0.4, stage)
      assert.equal(harness.savedFonts.at(-1), 0.9, stage)
      assert.equal(harness.themes.at(-1), 'green', stage)
      assert.ok(harness.updates.length >= 2, stage)
    }
  }
})

test('external restore keeps profile pending and leaves snapshot untouched when transactional apply fails', async() => {
  const harness = createApplyHarness('saveFontSize')
  const { SETTINGS_SNAPSHOT_PATH, parseSettingsSnapshot } = harness.loader.load('src/core/settingsSnapshot.ts')
  const { fontSize, ...snapshotInfo } = harness.snapshot
  const snapshotText = JSON.stringify({
    schemaVersion: 1,
    ...snapshotInfo,
    ui: { fontSize },
  })
  assert.equal(parseSettingsSnapshot(snapshotText).fontSize, 1.2)
  const access = makeAccess(new Map([
    [SETTINGS_SNAPSHOT_PATH, Buffer.from(snapshotText)],
  ]))
  const { syncExternalSettingsFromAccess } = harness.loader.load('src/core/settingsSync.ts')
  await assert.rejects(() => syncExternalSettingsFromAccess(access), /saveFontSize failed/)
  assert.equal(harness.readyCalls, 0)
  assert.equal(harness.fresh, true)
  assert.deepEqual(access.writes, [])
  assert.equal(harness.settingState.setting['player.volume'], 0.4)
  assert.equal(harness.commonState.fontSize, 0.9)
})

test('overlapping settings imports serialize and a failed earlier import cannot overwrite a later success', async() => {
  const harness = createApplyHarness('saveFontSize', { deferFirstSave: true })
  const { applySettingsSnapshot } = harness.loader.load('src/core/settingsSync.ts')
  const snapshotA = {
    ...harness.snapshot,
    preferences: { ...harness.snapshot.preferences, 'player.volume': 0.8 },
  }
  const snapshotB = {
    ...harness.snapshot,
    preferences: {
      ...harness.snapshot.preferences,
      'player.volume': 0.6,
      'download.quality': '128k',
    },
    fontSize: 1.1,
  }
  const first = applySettingsSnapshot(snapshotA)
  await harness.saveDataStarted
  const second = applySettingsSnapshot(snapshotB)
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(harness.settingState.setting['player.volume'], 0.4)
  assert.equal(harness.updates.length, 0)
  harness.releaseSaveData()
  const results = await Promise.allSettled([first, second])
  assert.equal(results[0].status, 'rejected')
  assert.equal(results[1].status, 'fulfilled')
  assert.equal(harness.settingState.setting['player.volume'], 0.6)
  assert.equal(harness.settingState.setting['download.quality'], '128k')
  assert.equal(harness.commonState.fontSize, 1.1)
  assert.equal(harness.saves.at(-1).value['player.volume'], 0.6)
  assert.equal(harness.savedFonts.at(-1), 1.1)
})

test('snapshot flush waits for an in-flight import and never persists rolled-back settings', async() => {
  const files = new Map()
  const access = makeAccess(files)
  const harness = createApplyHarness('saveFontSize', {
    deferFirstSave: true,
    initialFresh: false,
    backend: { beginAccess: async() => access },
  })
  const {
    applySettingsSnapshot,
    flushSettingsSnapshotWrite,
    scheduleSettingsSnapshotWrite,
  } = harness.loader.load('src/core/settingsSync.ts')
  const { parseSettingsSnapshot, SETTINGS_SNAPSHOT_PATH } = harness.loader.load('src/core/settingsSnapshot.ts')

  scheduleSettingsSnapshotWrite()
  const importing = applySettingsSnapshot(harness.snapshot)
  await harness.saveDataStarted
  const flushing = flushSettingsSnapshotWrite()
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.deepEqual(access.writes, [])
  harness.releaseSaveData()
  await assert.rejects(importing, /saveFontSize failed/)
  await flushing

  const written = parseSettingsSnapshot(Buffer.from(files.get(SETTINGS_SNAPSHOT_PATH)).toString('utf8'))
  assert.equal(written.preferences['player.volume'], 0.4)
  assert.equal(written.preferences['download.quality'], '320k')
  assert.equal(written.preferences['theme.id'], 'green')
  assert.equal(written.preferences['common.langId'], 'zh_cn')
  assert.equal(written.fontSize, 0.9)
})

test('failed deferred import preserves settings changed by the user and flush persists those changes', async() => {
  const files = new Map()
  const access = makeAccess(files)
  const harness = createApplyHarness('saveFontSize', {
    deferFirstSave: true,
    initialFresh: false,
    backend: { beginAccess: async() => access },
  })
  const {
    applySettingsSnapshot,
    flushSettingsSnapshotWrite,
    scheduleSettingsSnapshotWrite,
  } = harness.loader.load('src/core/settingsSync.ts')
  const { parseSettingsSnapshot, SETTINGS_SNAPSHOT_PATH } = harness.loader.load('src/core/settingsSnapshot.ts')

  scheduleSettingsSnapshotWrite()
  const importing = applySettingsSnapshot(harness.snapshot)
  await harness.saveDataStarted
  assert.equal(harness.settingState.setting['player.volume'], 0.4)
  harness.userUpdateSetting({
    'player.volume': 0.55,
    'list.isShowAlbumName': true,
  })
  harness.userSetFontSize(1)
  const flushing = flushSettingsSnapshotWrite()
  harness.releaseSaveData()
  await assert.rejects(importing, /saveFontSize failed/)
  await flushing

  assert.equal(harness.settingState.setting['player.volume'], 0.55)
  assert.equal(harness.settingState.setting['list.isShowAlbumName'], true)
  assert.equal(harness.commonState.fontSize, 1)
  const written = parseSettingsSnapshot(Buffer.from(files.get(SETTINGS_SNAPSHOT_PATH)).toString('utf8'))
  assert.equal(written.preferences['player.volume'], 0.55)
  assert.equal(written.preferences['list.isShowAlbumName'], true)
  assert.equal(written.fontSize, 1)
})

test('settings snapshot apply drops theme identifiers that are not installed on this device', async() => {
  const harness = createApplyHarness()
  harness.snapshot.preferences['theme.id'] = 'missing_theme'
  const { applySettingsSnapshot } = harness.loader.load('src/core/settingsSync.ts')
  await applySettingsSnapshot(harness.snapshot)
  assert.equal(harness.settingState.setting['theme.id'], 'green')
  assert.equal(harness.saves.at(-1).value['theme.id'], 'green')
  assert.equal(harness.themes.at(-1), 'green')
})

test('fresh setting profiles stay pending across restarts until explicitly marked ready', async() => {
  const store = new Map()
  const loader = createLoader({
    '@/config/constant': {
      storageDataPrefix: {
        setting: '@setting_v1',
        settingsProfileReady: '@settings_profile_ready_v1',
      },
      storageDataPrefixOld: { setting: '@setting' },
    },
    '@/config/migrateSetting': {
      migrateSetting: value => value,
      migrateOldSetting: value => value,
    },
    '@/config/migrate': {
      migrateListData: async() => {},
      migrateMetaData: async() => {},
    },
    '@/utils/tools': {
      tipDialog: async() => {},
      exitApp() {},
    },
    '@/plugins/storage': {
      getData: async key => store.has(key) ? store.get(key) : null,
      saveData: async(key, value) => { store.set(key, value) },
      removeData: async key => { store.delete(key) },
    },
    '@/store/setting/state': { setting: {} },
  })
  const config = loader.load('src/config/setting.ts')

  await config.initSetting()
  assert.equal(config.isSettingProfileFresh(), true)
  assert.equal(store.get('@settings_profile_ready_v1'), false)
  assert.ok(store.get('@setting_v1'))

  await config.initSetting()
  assert.equal(config.isSettingProfileFresh(), true)

  await config.markSettingProfileReady()
  assert.equal(config.isSettingProfileFresh(), false)
  assert.equal(store.get('@settings_profile_ready_v1'), true)

  await config.initSetting()
  assert.equal(config.isSettingProfileFresh(), false)

  store.delete('@settings_profile_ready_v1')
  await config.initSetting()
  assert.equal(config.isSettingProfileFresh(), false)
})

test('settings changes are debounced and flushed to the external backend atomically', async() => {
  const defaults = createLoader().load('src/config/defaultSetting.ts').default
  const { parseSettingsSnapshot } = createLoader().load('src/core/settingsSnapshot.ts')
  const files = new Map()
  const access = makeAccess(files)
  let beginCalls = 0
  const loader = createLoader({
    '@/config/constant': {
      storageDataPrefix: {
        setting: '@setting_v1',
        settingsProfileReady: '@settings_profile_ready_v1',
      },
    },
    '@/config/setting': {
      isSettingProfileFresh: () => false,
      markSettingProfileReady: async() => {},
    },
    '@/plugins/storage': { saveData: async() => {} },
    '@/store/setting/action': { __esModule: true, default: { updateSetting() {} } },
    '@/store/setting/state': { setting: { ...defaults, 'theme.id': 'green', 'download.quality': 'flac' } },
    '@/store/common/state': { fontSize: 1.1 },
    '@/store/common/action': { __esModule: true, default: { setFontSize() {} } },
    '@/store/theme/action': { __esModule: true, default: { setTheme() {} } },
    '@/theme/themes': {
      getAllThemes: async() => ({ themes: [{ id: 'green' }], userThemes: [] }),
      getThemeForSetting: async() => ({ id: 'green' }),
    },
    '@/lang/i18n': { setLanguage() {} },
    '@/utils/data': { getUserApiList: async() => [], saveFontSize: async() => {} },
    '@/utils/nativeModules/documentFolder': {
      createDocumentFolderBackend: () => ({
        async beginAccess() {
          beginCalls++
          return access
        },
      }),
    },
  })
  const { flushSettingsSnapshotWrite, scheduleSettingsSnapshotWrite } = loader.load('src/core/settingsSync.ts')
  scheduleSettingsSnapshotWrite()
  await flushSettingsSnapshotWrite()
  assert.equal(beginCalls, 1)
  const snapshot = parseSettingsSnapshot(Buffer.from(files.get('.lxmusic/settings-v1.json')).toString('utf8'))
  assert.equal(snapshot.preferences['theme.id'], 'green')
  assert.equal(snapshot.preferences['download.quality'], 'flac')
  assert.equal(snapshot.fontSize, 1.1)
  await flushSettingsSnapshotWrite()
  assert.equal(beginCalls, 1)
})

test('advanced settings labels exist in every locale and the settings registry exposes download and advanced', () => {
  const keys = [
    'setting_advanced',
    'setting_advanced_group_ui',
    'setting_advanced_group_player',
    'setting_advanced_group_search_list',
    'setting_backup_settings',
    'setting_backup_part_import_setting_tip_success',
    'setting_backup_part_import_setting_tip_failed',
    'setting_backup_part_export_setting_tip_success',
    'setting_backup_part_export_setting_tip_failed',
  ]
  for (const locale of ['zh-cn', 'zh-tw', 'en-us']) {
    const messages = JSON.parse(fs.readFileSync(path.join(root, 'src/lang', `${locale}.json`), 'utf8'))
    for (const key of keys) assert.equal(typeof messages[key], 'string', `${locale}:${key}`)
  }
  const categories = fs.readFileSync(path.join(root, 'src/screens/Home/Views/Setting/categories.ts'), 'utf8')
  assert.match(categories, /'download'/)
  assert.match(categories, /'advanced'/)
  assert.doesNotMatch(categories, /\n  'search',|\n  'list',/)
  const advanced = fs.readFileSync(path.join(root, 'src/screens/Home/Views/Setting/settings/Advanced/index.tsx'), 'utf8')
  assert.match(advanced, /IsEnableAudioOffload/)
  assert.match(advanced, /AdditionalOptions/)
  assert.match(advanced, /IsShowHotSearch/)
  assert.match(advanced, /isBluetoothLyricSupported/)
})
