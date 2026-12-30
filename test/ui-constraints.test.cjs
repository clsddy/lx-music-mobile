const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

const root = path.join(__dirname, '..')
const read = relativePath => fs.readFileSync(path.join(root, relativePath), 'utf8')

const loadTs = relativePath => {
  const filename = path.join(root, relativePath)
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText
  const exports = {}
  const module = { exports }
  // eslint-disable-next-line no-new-func
  new Function('exports', 'module', code)(exports, module)
  return module.exports
}

const loadTsWithMocks = (relativePath, mocks) => {
  const filename = path.join(root, relativePath)
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText
  const exports = {}
  const module = { exports }
  const localRequire = id => {
    if (Object.prototype.hasOwnProperty.call(mocks, id)) return mocks[id]
    throw new Error(`Unexpected require(${JSON.stringify(id)}) while loading ${relativePath}`)
  }
  // eslint-disable-next-line no-new-func
  new Function('exports', 'module', 'require', code)(exports, module, localRequire)
  return module.exports
}


const collectAnonymousIconControls = (filename, text) => {
  const controlTags = new Set(['Button', 'Pressable', 'TouchableOpacity', 'TouchableHighlight'])
  const violations = []
  if (!/<(?:Button|Pressable|TouchableOpacity|TouchableHighlight)\b/.test(text)) return violations
  const sf = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const tagName = node => ts.isJsxElement(node) ? node.openingElement.tagName.getText(sf) : node.tagName.getText(sf)
  const isIconLike = node => {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) return tagName(node) === 'Icon'
    if (ts.isParenthesizedExpression(node)) return isIconLike(node.expression)
    if (ts.isJsxExpression(node)) return !!node.expression && isIconLike(node.expression)
    if (ts.isConditionalExpression(node)) return isIconLike(node.whenTrue) && isIconLike(node.whenFalse)
    return false
  }
  const hasLabel = attrs => attrs.properties.some(prop => ts.isJsxAttribute(prop) && prop.name.getText(sf) === 'accessibilityLabel')
  const visit = node => {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = tagName(node)
      if (controlTags.has(tag)) {
        const attrs = ts.isJsxElement(node) ? node.openingElement.attributes : node.attributes
        const children = ts.isJsxElement(node)
          ? node.children.filter(child => !(ts.isJsxText(child) && child.containsOnlyTriviaWhiteSpaces))
          : []
        const iconOnly = children.length > 0 && children.every(isIconLike)
        if (iconOnly && !hasLabel(attrs)) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
          violations.push(`${path.relative(root, filename)}:${line + 1} <${tag}>`)
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return violations
}

const findAnonymousIconControls = () => {
  const roots = ['src/screens', 'src/components']
  const violations = []
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(tsx|jsx|ts|js)$/.test(entry.name)) {
        violations.push(...collectAnonymousIconControls(full, fs.readFileSync(full, 'utf8')))
      }
    }
  }
  for (const dir of roots) walk(path.join(root, dir))
  return violations
}

test('design tokens expose unscaled spacing, typography, radius and touch values', () => {
  const tokens = loadTs('src/theme/tokens.ts')
  assert.equal(tokens.Touch.minTarget, 44)
  assert.deepEqual(Object.values(tokens.Space), [4, 8, 12, 16, 20, 24])
  assert.ok(tokens.FontSize.caption < tokens.FontSize.small)
  assert.ok(tokens.FontSize.small < tokens.FontSize.bodyLg)
  assert.ok(tokens.FontSize.bodyLg < tokens.FontSize.heading)
  assert.ok(tokens.Radius.xs < tokens.Radius.lg)
})

test('IconButton enforces a 44dp touch target and an accessibility label', () => {
  const source = read('src/components/common/IconButton.tsx')
  assert.match(source, /accessibilityRole="button"/)
  assert.match(source, /accessibilityLabel=\{label\}/)
  assert.match(source, /minWidth:\s*Touch\.minTarget/)
  assert.match(source, /minHeight:\s*Touch\.minTarget/)
})

test('download list actions are explicit and localized instead of hidden long press', () => {
  const source = read('src/screens/Home/Views/Download/index.js')
  assert.doesNotMatch(source, /onLongPress/)
  assert.doesNotMatch(source, /[\u4e00-\u9fff]/)
  assert.match(source, /download_remove_record/)
  assert.match(source, /download_remove_file/)
  assert.match(source, /download_remove_record_message/)
  assert.match(source, /download_remove_file_message/)
  assert.match(source, /more_actions/)
  assert.match(source, /showRowError/)
  assert.match(source, /confirmDialog\(/)
})

test('download action copy exists in all three languages', () => {
  const keys = [
    'download_remove_record',
    'download_remove_file',
    'download_remove_record_title',
    'download_remove_record_message',
    'download_remove_file_title',
    'download_remove_file_message',
    'more_actions',
  ]
  for (const locale of ['zh-cn', 'zh-tw', 'en-us']) {
    const messages = JSON.parse(read(`src/lang/${locale}.json`))
    for (const key of keys) {
      assert.equal(typeof messages[key], 'string', `${locale} missing ${key}`)
      assert.ok(messages[key].trim().length > 0, `${locale} has empty ${key}`)
    }
    assert.match(messages.download_remove_record_message, /\{name\}/)
    assert.match(messages.download_remove_file_message, /\{name\}/)
  }
})

test('all language files keep the same key set', () => {
  const locales = ['zh-cn', 'zh-tw', 'en-us']
  const keySets = locales.map(locale => new Set(Object.keys(JSON.parse(read(`src/lang/${locale}.json`)))))
  for (let i = 0; i < locales.length; i++) {
    for (let j = i + 1; j < locales.length; j++) {
      const missing = [...keySets[i]].filter(key => !keySets[j].has(key))
      const extra = [...keySets[j]].filter(key => !keySets[i].has(key))
      assert.deepEqual(missing, [], `${locales[j]} missing keys from ${locales[i]}`)
      assert.deepEqual(extra, [], `${locales[j]} has keys not in ${locales[i]}`)
    }
  }
})

test('list rows expose visible more menus instead of long-press-only actions', () => {
  for (const file of [
    'src/components/OnlineList/ListItem.tsx',
    'src/screens/Home/Views/Mylist/MusicList/ListItem.tsx',
    'src/screens/Home/Views/Mylist/MyList/List.tsx',
    'src/screens/Home/Views/Leaderboard/BoardsList/ListItem.tsx',
  ]) {
    const source = read(file)
    assert.match(source, /MoreButton/, `${file} should render MoreButton`)
    assert.match(source, /more_actions/, `${file} should label the more button`)
  }
  assert.doesNotMatch(read('src/screens/Home/Views/Leaderboard/BoardsList/ListItem.tsx'), /onLongPress/)
  assert.doesNotMatch(read('src/screens/Home/Views/Search/BlankView/HistorySearch.tsx'), /onLongPress/)
  assert.doesNotMatch(read('src/screens/Home/Views/Mylist/MusicList/ActiveList.tsx'), /onLongPress/)
})

test('single list removal asks for confirmation and only removes after confirm', async() => {
  const calls = { confirm: [], remove: [] }
  let confirmResult = false
  const handleRemove = loadTsWithMocks('src/screens/Home/Views/Mylist/MusicList/listAction.ts', {
    '@/core/list': {
      __esModule: true,
      addListMusics: async() => {},
      removeListMusics: async(...args) => { calls.remove.push(args) },
      updateListMusicPosition: async() => {},
      updateListMusics: async() => {},
    },
    '@/core/player/player': { __esModule: true, playList: async() => {}, playListById: async() => {}, playNext: async() => {} },
    '@/core/player/tempPlayList': { __esModule: true, addTempPlayList: () => {} },
    '@/store/setting/state': {
      __esModule: true,
      default: {
        setting: {
          'list.addMusicLocationType': 'bottom',
          'common.shareType': 'copy',
          'download.fileName': '{name}',
        },
      },
    },
    '@/utils': { __esModule: true, similar: () => 0, sortInsert: () => {}, toOldMusicInfo: musicInfo => musicInfo },
    '@/utils/tools': {
      __esModule: true,
      confirmDialog: async(options) => {
        calls.confirm.push(options)
        return confirmResult
      },
      openUrl: async() => {},
      shareMusic: () => {},
      toast: () => {},
    },
    '@/core/dislikeList': { __esModule: true, addDislikeInfo: async() => {}, hasDislike: () => false },
    '@/store/player/state': { __esModule: true, default: { playMusicInfo: { musicInfo: null, listId: null } } },
    '@/utils/musicSdk': { __esModule: true, default: {} },
    '@/utils/listManage': { __esModule: true, getListMusicSync: () => [] },
    '@/core/music/downloader': { __esModule: true, downloadMusicToLocal: async() => {}, isMusicDownloading: () => false },
    '@/utils/data': { __esModule: true, clearMusicUrlByMusic: async() => {} },
  }).handleRemove

  const previousI18n = global.i18n
  global.i18n = {
    t: (key, values) => values ? `${key}:${JSON.stringify(values)}` : key,
  }
  try {
    const musicInfo = { id: 'music-1', name: 'Song', singer: 'Singer', meta: { albumName: '' } }
    let cancelCount = 0
    const onCancel = () => { cancelCount++ }

    await handleRemove('list-1', musicInfo, [], onCancel)
    assert.equal(calls.confirm.length, 1)
    assert.deepEqual(calls.confirm[0], {
      message: 'list_remove_tip:{"name":"Song"}',
      confirmButtonText: 'list_remove_tip_button',
    })
    assert.equal(calls.remove.length, 0, 'must not remove when confirmation is cancelled')
    assert.equal(cancelCount, 0)

    confirmResult = true
    await handleRemove('list-1', musicInfo, [], onCancel)
    assert.equal(calls.confirm.length, 2)
    assert.deepEqual(calls.confirm[1], calls.confirm[0])
    assert.deepEqual(calls.remove, [['list-1', ['music-1']]])
    assert.equal(cancelCount, 0)

    await handleRemove('list-1', musicInfo, [{ id: 'music-a' }, { id: 'music-b' }], onCancel)
    assert.equal(calls.confirm.length, 3)
    assert.equal(calls.confirm[2].message, 'list_remove_music_multi_tip:{"num":2}')
    assert.deepEqual(calls.remove[1], ['list-1', ['music-a', 'music-b']])
    assert.equal(cancelCount, 1)
  } finally {
    global.i18n = previousI18n
  }
  assert.match(read('src/screens/Home/Views/Mylist/MusicList/ListMenu.tsx'), /list_remove_music/)
})

test('board rows keep the more action as a sibling accessible control', () => {
  const source = read('src/screens/Home/Views/Leaderboard/BoardsList/ListItem.tsx')
  assert.match(source, /<View[\s\S]*?<Button[\s\S]*?<\/Button>\s*<MoreButton/)
  assert.doesNotMatch(source, /<Button[\s\S]*?<MoreButton[\s\S]*?<\/Button>/)
  assert.match(source, /minHeight: 44/)
})

test('accessibility label templates interpolate names in every language', () => {
  for (const locale of ['zh-cn', 'zh-tw', 'en-us']) {
    const lang = JSON.parse(read(`src/lang/${locale}.json`))
    assert.match(lang.search_history_remove, /\{name\}/, `${locale} search_history_remove must include {name}`)
    assert.match(lang.play_detail_open_label, /\{name\}/, `${locale} play_detail_open_label must include {name}`)
  }
  const history = read('src/screens/Home/Views/Search/BlankView/HistorySearch.tsx')
  assert.match(history, /label=\{t\('search_history_remove', \{ name: keyword \}\)\}/)
  assert.doesNotMatch(history, /：/)
  const title = read('src/components/player/PlayerBar/components/Title.tsx')
  assert.match(title, /t\('play_detail_open_label', \{ name: title \}\)/)
  assert.doesNotMatch(title, /：/)
})

test('multi-select has an explicit visible entry in each list surface', () => {
  assert.match(read('src/screens/Home/Views/Mylist/MusicList/ActiveList.tsx'), /list_select_mode/)
  assert.match(read('src/screens/Home/Views/Search/HeaderBar/index.tsx'), /list_select_mode/)
  assert.match(read('src/screens/Home/Views/Leaderboard/Vertical/HeaderBar/index.tsx'), /list_select_mode/)
  assert.match(read('src/screens/Home/Views/Leaderboard/Horizontal/index.tsx'), /list_select_mode/)
  assert.match(read('src/screens/SonglistDetail/ActionBar.tsx'), /list_select_mode/)
})

test('seek bar is unified with a 44dp touch target and accessibility attributes', () => {
  assert.equal(fs.existsSync(path.join(root, 'src/components/player/Progress.tsx')), false)
  assert.equal(fs.existsSync(path.join(root, 'src/components/player/ProgressBar.tsx')), false)
  const seekBar = read('src/components/player/SeekBar.tsx')
  assert.match(seekBar, /height = Touch\.minTarget/)
  assert.match(seekBar, /accessibilityRole=\{seekable \? 'adjustable' : 'progressbar'\}/)
  assert.match(seekBar, /accessibilityValue=/)
  assert.match(seekBar, /onAccessibilityAction=/)
  for (const file of [
    'src/components/player/PlayerBar/components/PlayInfo.tsx',
    'src/screens/PlayDetail/Vertical/Player/components/PlayInfo.tsx',
    'src/screens/PlayDetail/Horizontal/Player/PlayInfo.tsx',
  ]) {
    assert.match(read(file), /components\/player\/SeekBar/, `${file} should use SeekBar`)
  }
})

test('player controls are labelled buttons', () => {
  const playerBarControls = read('src/components/player/PlayerBar/components/ControlBtn.tsx')
  assert.match(playerBarControls, /IconButton/)
  assert.match(playerBarControls, /label=\{t\('play_next'\)\}/)
  assert.match(playerBarControls, /label=\{t\(isPlay \? 'pause' : 'play'\)\}/)
  for (const file of [
    'src/screens/PlayDetail/Vertical/Player/components/ControlBtn.tsx',
    'src/screens/PlayDetail/Horizontal/Player/ControlBtn.tsx',
  ]) {
    const source = read(file)
    assert.match(source, /accessibilityRole="button"/)
    assert.match(source, /accessibilityLabel=\{t\('play_prev'\)\}/)
    assert.match(source, /accessibilityLabel=\{t\('play_next'\)\}/)
  }
})

test('discover navigation uses one segmented header and no stacked titles', () => {
  const discover = read('src/screens/Home/Views/Discover/index.tsx')
  assert.doesNotMatch(discover, /DiscoverTab\b/)
  assert.doesNotMatch(discover, /styles\.tabs/)
  const verticalHeader = read('src/screens/Home/Vertical/Header.tsx')
  const horizontalHeader = read('src/screens/Home/Horizontal/Header.tsx')
  for (const header of [verticalHeader, horizontalHeader]) {
    assert.match(header, /DiscoverTabs/)
    assert.match(header, /isDiscoverNavId/)
    assert.doesNotMatch(header, /SearchTypeSelector/)
  }
  assert.match(read('src/screens/Home/Views/Search/index.tsx'), /<SearchTypeSelector \/>/)
  assert.doesNotMatch(read('src/screens/Home/Views/Search/SearchTypeSelector.tsx'), /flexDirection: 'row'/)
  assert.match(read('src/components/common/SegmentedTabs.tsx'), /minHeight:\s*Touch\.minTarget/)
})

test('settings headers show the current category title in both orientations', () => {
  const vertical = read('src/screens/Home/Views/Setting/Vertical/Main.tsx')
  assert.match(vertical, /t\(`setting_\$\{activeId\}`\)/)
  assert.doesNotMatch(vertical, />\{t\('back'\)\}</)
  assert.match(vertical, /IconButton/)
  const horizontal = read('src/screens/Home/Views/Setting/Horizontal/index.tsx')
  assert.match(horizontal, /t\(`setting_\$\{activeId\}`\)/)
  for (const locale of ['zh-cn', 'zh-tw', 'en-us']) {
    assert.ok(JSON.parse(read(`src/lang/${locale}.json`)).setting_help)
  }
})

test('play detail exposes a visible locate-in-list action and labelled header controls', () => {
  for (const file of [
    'src/screens/PlayDetail/Vertical/components/Header.tsx',
    'src/screens/PlayDetail/Horizontal/components/Header.tsx',
  ]) {
    const source = read(file)
    assert.match(source, /jumpListPosition\(\)/)
    assert.match(source, /player_locate_in_list/)
    assert.match(source, /(?:label|accessibilityLabel)=\{t\('back'\)\}/)
  }
  for (const file of [
    'src/screens/PlayDetail/Vertical/components/Btn.tsx',
    'src/screens/PlayDetail/Horizontal/components/Btn.tsx',
    'src/screens/PlayDetail/Vertical/Player/components/MoreBtn/Btn.tsx',
    'src/screens/PlayDetail/Horizontal/MoreBtn/Btn.tsx',
  ]) {
    const source = read(file)
    assert.match(source, /label: string/)
    assert.match(source, /accessibilityLabel=\{label\}/)
  }
  for (const locale of ['zh-cn', 'zh-tw', 'en-us']) {
    const lang = JSON.parse(read(`src/lang/${locale}.json`))
    assert.ok(lang.player_locate_in_list)
    assert.ok(lang.player_comment)
    assert.ok(lang.player_desktop_lyric)
    assert.ok(lang.player_play_mode)
  }
})

test('shared controls expose button roles and labels', () => {
  const button = read('src/components/common/Button.tsx')
  assert.match(button, /accessibilityRole="button"/)
  const dropdown = read('src/components/common/DorpDownMenu.tsx')
  assert.match(dropdown, /accessibilityLabel/)
  assert.match(read('src/components/SourceSelector.tsx'), /accessibilityLabel=\{t\('source_selector_label'\)\}/)
  const input = read('src/components/common/Input.tsx')
  assert.match(input, /accessibilityLabel=\{t\('clear_input'\)\}/)
  assert.match(input, /hitSlop=/)
  assert.match(read('src/screens/Home/Views/Search/HeaderBar/SearchInput.tsx'), /t\('search_input_placeholder'\)/)
  const aside = read('src/screens/Home/Horizontal/Aside.tsx')
  assert.match(aside, /accessibilityLabel=\{t\(id\)\}/)
  for (const file of [
    'src/components/player/PlayerBar/components/Pic.tsx',
    'src/components/player/PlayerBar/components/Title.tsx',
  ]) {
    assert.match(read(file), /accessibilityLabel=.*play_detail_open/)
  }
})

test('search and songlist navigation controls meet 44dp touch targets', () => {
  for (const file of [
    'src/screens/Home/Views/Search/HeaderBar/index.tsx',
    'src/screens/Home/Views/SongList/HeaderBar/index.tsx',
  ]) {
    const source = read(file)
    assert.match(source, /height: 44/)
    assert.doesNotMatch(source, /height: 38/)
  }
  const sortTab = read('src/screens/Home/Views/SongList/HeaderBar/SortTab.tsx')
  assert.match(sortTab, /accessibilityRole="tab"/)
  assert.match(sortTab, /accessibilityState=\{\{ selected: activeId == s\.id \}\}/)
  assert.match(sortTab, /minHeight: 44/)
  assert.match(read('src/screens/Home/Views/SongList/HeaderBar/Tag/CurrentTagBtn.tsx'), /accessibilityLabel=/)
  assert.match(read('src/screens/Home/Views/SongList/HeaderBar/OpenList/index.tsx'), /accessibilityLabel=\{t\('songlist_open'\)\}/)
  assert.match(read('src/screens/Home/Views/Search/BlankView/HotSearch.tsx'), /minHeight: Touch\.minTarget/)
  assert.match(read('src/screens/Home/Views/Search/BlankView/HistorySearch.tsx'), /minHeight: Touch\.minTarget/)
  const songlistItem = read('src/screens/Home/Views/SongList/components/Songlist/ListItem.tsx')
  assert.match(songlistItem, /accessibilityRole="button"/)
  assert.match(songlistItem, /c-000/)
  assert.doesNotMatch(songlistItem, /color="#fff"/)
})

test('lists share loading, empty and retry states', () => {
  const state = read('src/components/common/ListState.tsx')
  assert.match(state, /Touch\.minTarget/)
  assert.match(state, /list_loading/)
  assert.match(state, /list_empty/)
  assert.match(state, /list_error/)
  assert.match(state, /list_retry/)
  for (const file of [
    'src/components/OnlineList/List.tsx',
    'src/screens/Home/Views/SongList/components/Songlist/List.tsx',
  ]) {
    const source = read(file)
    assert.match(source, /ListState/)
    assert.match(source, /ListEmptyComponent=\{emptyComponent\}/)
    assert.match(source, /kind="error"/)
    assert.match(source, /kind="empty"/)
  }
  for (const locale of ['zh-cn', 'zh-tw', 'en-us']) {
    const lang = JSON.parse(read(`src/lang/${locale}.json`))
    for (const key of ['list_empty', 'list_retry', 'clear_input', 'search_input_placeholder', 'source_selector_label', 'play_detail_open']) {
      assert.ok(lang[key], `${locale} missing ${key}`)
    }
  }
  for (const file of [
    'src/components/OnlineList/MultipleModeBar.tsx',
    'src/screens/Home/Views/Mylist/MusicList/MultipleModeBar.tsx',
  ]) {
    const source = read(file)
    assert.doesNotMatch(source, /rgba\(0,0,0,0\)/)
    assert.doesNotMatch(source, /<TouchableOpacity/)
  }
})

test('Icon is imported as a named export everywhere', () => {
  const files = fs.readdirSync(path.join(root, 'src/screens/Home/Views/Download'))
  for (const file of files) {
    if (!/\.(js|tsx?)$/.test(file)) continue
    const source = read(`src/screens/Home/Views/Download/${file}`)
    assert.doesNotMatch(source, /import Icon from '@\/components\/common\/Icon'/)
  }
  assert.match(read('src/screens/Home/Views/Download/index.js'), /import \{ Icon \} from '@\/components\/common\/Icon'/)
})

test('main-path icon actions are labelled 44dp controls', () => {
  assert.deepEqual(
    findAnonymousIconControls(),
    [],
    'icon-only Button/Pressable/TouchableOpacity/TouchableHighlight controls must be replaced with labelled IconButton',
  )
  const arrowHandlerSample = `const X = () => (
  <TouchableOpacity onPress={() => doSomething()}>
    <Icon name="close" />
  </TouchableOpacity>
)`
  assert.equal(collectAnonymousIconControls('synthetic-arrow.tsx', arrowHandlerSample).length, 1)
  assert.equal(collectAnonymousIconControls('synthetic-labelled.tsx', arrowHandlerSample.replace('<TouchableOpacity', '<TouchableOpacity accessibilityLabel="Close"')).length, 0)
  assert.equal(collectAnonymousIconControls('synthetic-text.tsx', arrowHandlerSample.replace('<Icon name="close" />', '<Text>Close</Text>')).length, 0)
  const list = read('src/screens/Home/Views/Mylist/MyList/List.tsx')
  assert.match(list, /MoreButton/)
  assert.match(list, /label=\{t\('list_more_actions', \{ name: item\.name \}\)\}/)
  assert.match(list, /ITEM_HEIGHT = Math\.max\(scaleSizeH\(40\), Touch\.minTarget\)/)

  const duplicate = read('src/screens/Home/Views/Mylist/MyList/DuplicateMusic.tsx')
  assert.match(duplicate, /label=\{t\('play_named', \{ name: info\.musicInfo\.name \}\)\}/)
  assert.match(duplicate, /label=\{t\('remove_named', \{ name: info\.musicInfo\.name \}\)\}/)
  assert.doesNotMatch(duplicate, /<Icon\b/)

  const toggle = read('src/screens/Home/Views/Mylist/MusicList/MusicToggleModal.tsx')
  assert.match(toggle, /label=\{t\('music_source_detail_named', \{ name: info\.name \}\)\}/)
  assert.match(toggle, /label=\{t\('play_named', \{ name: info\.name \}\)\}/)
  assert.doesNotMatch(toggle, /<Icon\b/)

  const popup = read('src/components/common/Popup.tsx')
  assert.match(popup, /IconButton/)
  assert.match(popup, /name="close"/)
  assert.match(popup, /label=\{t\('close'\)\}/)
  assert.doesNotMatch(popup, /<TouchableOpacity/)

  const playLine = read('src/screens/PlayDetail/components/PlayLine.tsx')
  assert.match(playLine, /IconButton/)
  assert.match(playLine, /label=\{t\('play_lyric_line'\)\}/)
  assert.match(playLine, /height: Touch\.minTarget/)
  assert.match(playLine, /marginTop: -Touch\.minTarget \/ 2/)
  assert.doesNotMatch(playLine, /<TouchableOpacity/)

  const chooseHeader = read('src/components/common/ChoosePath/components/Header.tsx')
  assert.match(chooseHeader, /label=\{t\('choose_path_open_storage'\)\}/)
  assert.match(chooseHeader, /label=\{t\('create_new_folder'\)\}/)
  assert.match(chooseHeader, /label=\{t\('refresh_action'\)\}/)
  assert.match(chooseHeader, /Touch\.minTarget/)
  assert.doesNotMatch(chooseHeader, /<TouchableOpacity/)

  const openStorage = read('src/components/common/ChoosePath/components/OpenStorageModal.tsx')
  assert.match(openStorage, /label=\{global\.i18n\.t\('open_storage_remove_managed_folder', \{ path \}\)\}/)
  assert.doesNotMatch(openStorage, /<Icon\b/)

  const soundEffectPath = 'src/components/player/SoundEffectControl.tsx'
  if (fs.existsSync(path.join(root, soundEffectPath))) {
    const soundEffect = read(soundEffectPath)
    assert.match(soundEffect, /name="help"/)
    assert.match(soundEffect, /label=\{t\('setting_play_sound_effect_pitch_help'\)\}/)
    assert.doesNotMatch(soundEffect, /<TouchableOpacity[^>]*onPress=\{onShowTip\}/)
  }


  const userApiList = read('src/screens/Home/Views/Setting/settings/Basic/UserApiEditModal/List.tsx')
  assert.match(userApiList, /IconButton/)
  assert.match(userApiList, /label=\{t\('remove_named', \{ name: item\.name \}\)\}/)
  assert.doesNotMatch(userApiList, /<TouchableOpacity/)

  const syncHistory = read('src/screens/Home/Views/Setting/settings/Sync/History.tsx')
  assert.match(syncHistory, /IconButton/)
  assert.match(syncHistory, /name="remove"/)
  assert.match(syncHistory, /label=\{t\('sync_history_remove_named', \{ name: item \}\)\}/)

  const commentHeader = read('src/screens/Comment/components/Header.tsx')
  assert.match(commentHeader, /IconButton/)
  assert.match(commentHeader, /label=\{t\('back'\)\}/)
  assert.match(commentHeader, /Touch\.minTarget/)
  assert.doesNotMatch(commentHeader, /\n\s*<TouchableOpacity/)

  const commentIndex = read('src/screens/Comment/index.tsx')
  assert.match(commentIndex, /IconButton/)
  assert.match(commentIndex, /label=\{t\('comment_refresh_action'\)\}/)
  assert.match(commentIndex, /Touch\.minTarget/)

  const dialog = read('src/components/common/Dialog.tsx')
  assert.match(dialog, /IconButton/)
  assert.match(dialog, /name="close"/)
  assert.match(dialog, /label=\{t\('close'\)\}/)
  assert.match(dialog, /Touch\.minTarget/)
  assert.doesNotMatch(dialog, /<TouchableHighlight/)

  const placeholders = {
    list_more_actions: '{name}',
    play_named: '{name}',
    remove_named: '{name}',
    music_source_detail_named: '{name}',
    open_storage_remove_managed_folder: '{path}',
    sync_history_remove_named: '{name}',
  }
  const plainKeys = [
    'play_lyric_line',
    'choose_path_open_storage',
    'refresh_action',
    'setting_play_sound_effect_pitch_help',
    'comment_refresh_action',
  ]
  for (const locale of ['zh-cn', 'zh-tw', 'en-us']) {
    const lang = JSON.parse(read(`src/lang/${locale}.json`))
    for (const [key, placeholder] of Object.entries(placeholders)) {
      assert.equal(typeof lang[key], 'string', `${locale} missing ${key}`)
      assert.ok(lang[key].includes(placeholder), `${locale} ${key} must include ${placeholder}`)
    }
    for (const key of plainKeys) {
      assert.ok(typeof lang[key] == 'string' && lang[key].trim().length, `${locale} missing ${key}`)
    }
  }
})
