const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const test = require('node:test')
const ts = require('typescript')

const root = path.join(__dirname, '..')

const loadTs = relativePath => {
  const filename = path.join(root, relativePath)
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText
  const exports = {}
  vm.runInNewContext(code, {
    exports,
    module: { exports },
    require: request => { throw new Error(`Unexpected import: ${request}`) },
  }, { filename })
  return exports
}

const createModuleLoader = overrides => {
  const cache = new Map()
  const loadFile = filePath => {
    const candidates = [filePath, `${filePath}.ts`, path.join(filePath, 'index.ts'), path.join(filePath, 'index.js')]
    const filename = candidates.find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile())
    assert.ok(filename, `Cannot resolve ${filePath}`)
    if (cache.has(filename)) return cache.get(filename)
    const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText
    const exports = {}
    cache.set(filename, exports)
    const localRequire = request => {
      if (Object.prototype.hasOwnProperty.call(overrides, request)) return overrides[request]
      if (request.startsWith('@/')) return loadFile(path.join(root, 'src', request.slice(2)))
      if (request.startsWith('.')) return loadFile(path.resolve(path.dirname(filename), request))
      throw new Error(`Unexpected import: ${request}`)
    }
    vm.runInNewContext(code, {
      exports,
      module: { exports },
      require: localRequire,
    }, { filename })
    return exports
  }
  return { load: relativePath => loadFile(path.join(root, relativePath)) }
}

test('primary home navigation groups all existing destinations into four tabs', () => {
  const navigation = loadTs('src/screens/Home/navigation.ts')
  assert.deepEqual(
    Array.from(navigation.HOME_PRIMARY_NAV, item => item.id),
    ['discover', 'library', 'download', 'settings'],
  )
  assert.deepEqual(
    Array.from(navigation.HOME_PRIMARY_NAV, item => item.titleKey),
    ['nav_discover', 'nav_library', 'nav_download', 'nav_setting'],
  )
  for (const id of ['nav_search', 'nav_songlist', 'nav_top']) {
    assert.equal(navigation.getHomePrimaryId(id), 'discover')
    assert.equal(navigation.isDiscoverNavId(id), true)
  }
  assert.equal(navigation.getHomePrimaryId('nav_love'), 'library')
  assert.equal(navigation.getHomePrimaryId('nav_download'), 'download')
  assert.equal(navigation.getHomePrimaryId('nav_setting'), 'settings')
  assert.equal(navigation.getHomePrimaryTitleKey('nav_search'), 'nav_discover')
  assert.equal(navigation.getHomePrimaryTitleKey('nav_top'), 'nav_discover')
  assert.equal(navigation.getHomePrimaryTarget('discover', 'nav_top'), 'nav_top')
  assert.equal(navigation.getHomePrimaryTarget('library', 'nav_top'), 'nav_love')
  assert.equal(navigation.getHomePrimaryTarget('download', 'nav_top'), 'nav_download')
  assert.equal(navigation.getHomePrimaryTarget('settings', 'nav_top'), 'nav_setting')
})

test('settings directory groups every category exactly once and every locale has the new labels', () => {
  const { SETTING_SCREENS, SETTING_GROUPS, SETTING_CATEGORY_ICONS } = loadTs('src/screens/Home/Views/Setting/categories.ts')
  const groupedIds = Array.from(SETTING_GROUPS, group => Array.from(group.ids)).flat()
  assert.deepEqual(groupedIds, Array.from(SETTING_SCREENS))
  assert.equal(new Set(groupedIds).size, SETTING_SCREENS.length)
  assert.deepEqual(Object.keys(SETTING_CATEGORY_ICONS).sort(), Array.from(SETTING_SCREENS).sort())

  for (const locale of ['zh-cn', 'zh-tw', 'en-us']) {
    const messages = JSON.parse(fs.readFileSync(path.join(root, 'src/lang', `${locale}.json`), 'utf8'))
    for (const key of [
      'nav_discover',
      'nav_library',
      'discover_songlist',
      'download_status_completed',
      ...SETTING_GROUPS.map(group => group.titleKey),
    ]) {
      assert.equal(typeof messages[key], 'string', `${locale}:${key}`)
      assert.ok(messages[key].length > 0, `${locale}:${key}`)
    }
    for (const id of SETTING_SCREENS) {
      const key = `setting_desc_${id}`
      assert.equal(typeof messages[key], 'string', `${locale}:${key}`)
      assert.ok(messages[key].length > 0, `${locale}:${key}`)
    }
  }
})

test('home shell and settings use the layered navigation instead of the legacy duplicate drawers', () => {
  const bottomBar = fs.readFileSync(path.join(root, 'src/screens/Home/components/BottomBar.tsx'), 'utf8')
  assert.match(bottomBar, /HOME_PRIMARY_NAV/)
  assert.doesNotMatch(bottomBar, /NAV_MENUS\.map/)

  const verticalContent = fs.readFileSync(path.join(root, 'src/screens/Home/Vertical/Content.tsx'), 'utf8')
  assert.doesNotMatch(verticalContent, /DrawerNav|DrawerLayoutFixed/)
  assert.equal(fs.existsSync(path.join(root, 'src/screens/Home/Vertical/DrawerNav.tsx')), false)

  const horizontalIndex = fs.readFileSync(path.join(root, 'src/screens/Home/Horizontal/index.tsx'), 'utf8')
  assert.doesNotMatch(horizontalIndex, /from '\.\.\/components\/BottomBar'/)
  const horizontalAside = fs.readFileSync(path.join(root, 'src/screens/Home/Horizontal/Aside.tsx'), 'utf8')
  assert.match(horizontalAside, /HOME_PRIMARY_NAV/)
  assert.doesNotMatch(horizontalAside, /NAV_MENUS\.map/)

  const discover = fs.readFileSync(path.join(root, 'src/screens/Home/Views/Discover/index.tsx'), 'utf8')
  assert.match(discover, /DISCOVER_NAV_IDS\.map/)
  const discoverTabs = fs.readFileSync(path.join(root, 'src/screens/Home/Views/Discover/DiscoverTabs.tsx'), 'utf8')
  assert.match(discoverTabs, /DISCOVER_NAV_IDS\.map/)
  assert.match(discoverTabs, /testIDPrefix="discover-tab"/)
  const segmentedTabs = fs.readFileSync(path.join(root, 'src/components/common/SegmentedTabs.tsx'), 'utf8')
  assert.match(segmentedTabs, /testID=\{testIDPrefix \? `\$\{testIDPrefix\}-\$\{item\.id\}` : undefined\}/)

  const verticalSettings = fs.readFileSync(path.join(root, 'src/screens/Home/Views/Setting/Vertical/Main.tsx'), 'utf8')
  assert.match(verticalSettings, /SETTING_GROUPS\.map/)
  assert.match(verticalSettings, /testID=\{`setting-category-\$\{id\}`\}/)
  assert.match(verticalSettings, /testID="setting-detail-back"/)
  assert.match(verticalSettings, /useSettingDetailBackHandler\(activeId, handleBack\)/)
  assert.doesNotMatch(verticalSettings, /<FlatList/)
})

test('hidden settings detail never consumes Android back while another primary tab is active', () => {
  const { handleSettingDetailBack } = loadTs('src/screens/Home/Views/Setting/Vertical/backHandler.ts')
  let backCalls = 0
  assert.equal(handleSettingDetailBack('advanced', 'nav_download', () => { backCalls++ }), false)
  assert.equal(handleSettingDetailBack(null, 'nav_setting', () => { backCalls++ }), false)
  assert.equal(backCalls, 0)
  assert.equal(handleSettingDetailBack('advanced', 'nav_setting', () => { backCalls++ }), true)
  assert.equal(backCalls, 1)
})

test('settings detail back hook keeps its BackHandler listener synchronized with primary navigation', () => {
  let registeredHandler
  let removedHandler
  let cleanup
  const commonState = { navActiveId: 'nav_download' }
  const loader = createModuleLoader({
    react: {
      useCallback: callback => callback,
      useEffect: effect => {
        cleanup = effect()
      },
    },
    'react-native': {
      BackHandler: {
        addEventListener(event, handler) {
          assert.equal(event, 'hardwareBackPress')
          registeredHandler = handler
        },
        removeEventListener(event, handler) {
          assert.equal(event, 'hardwareBackPress')
          removedHandler = handler
        },
      },
    },
    '@/store/common/state': commonState,
  })
  const { useSettingDetailBackHandler } = loader.load(
    'src/screens/Home/Views/Setting/Vertical/useSettingDetailBackHandler.ts',
  )
  let backCalls = 0
  useSettingDetailBackHandler('advanced', () => { backCalls++ })
  assert.equal(typeof registeredHandler, 'function')
  assert.equal(registeredHandler(), false)
  assert.equal(backCalls, 0)

  commonState.navActiveId = 'nav_setting'
  assert.equal(registeredHandler(), true)
  assert.equal(backCalls, 1)
  cleanup()
  assert.equal(removedHandler, registeredHandler)
})
