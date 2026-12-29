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
  return {
    files,
    writes,
    async readText(name) {
      const value = files.get(name)
      return value == null ? null : Buffer.from(value).toString('utf8')
    },
    async writeTextAtomic(name, value) {
      files.set(name, Uint8Array.from(Buffer.from(value)))
      writes.push([name, value])
    },
    async release() {},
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
      'common.langId': 42,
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
    '@/theme/themes': { getTheme: async() => ({ id: 'restored-theme' }) },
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
  assert.deepEqual(themes, ['restored-theme'])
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
    '@/theme/themes': { getTheme: async() => ({ id: 'green' }) },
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
    '@/theme/themes': { getTheme: async() => ({ id: 'green' }) },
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
})
