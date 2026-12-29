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
    lx: { qualityList: {} },
    i18n: { t: value => value },
    ...globals,
  }
  const loadAbsolute = filePath => {
    const resolvedPath = fs.existsSync(filePath) ? filePath : `${filePath}.ts`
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

const makeAccess = ({
  files = new Map(),
  classifications = new Map(),
  oversized = new Set(),
  writes = [],
} = {}) => {
  const names = () => [...files.keys()].sort()
  const access = {
    rootPath: '/external-root',
    appRootPath: '/external-root/lxmusic',
    displayName: 'External',
    rootId: 'root-1',
    async readText(name) {
      const value = files.get(name)
      return value == null ? null : Buffer.from(value).toString('utf8')
    },
    async writeTextAtomic(name, value) {
      files.set(name, Uint8Array.from(Buffer.from(value)))
      writes.push([name, value])
    },
    async writeTextIfAbsent(name, value) {
      if (files.has(name)) {
        if ((classifications.get(name) ?? 'local') !== 'local') return 'conflict'
        const current = Buffer.from(files.get(name)).toString('utf8')
        return current === value ? 'unchanged' : 'conflict'
      }
      files.set(name, Uint8Array.from(Buffer.from(value)))
      writes.push([name, value])
      return 'written'
    },
    async removeTextIfEquals(name, expected) {
      if (!files.has(name)) return 'absent'
      if ((classifications.get(name) ?? 'local') !== 'local') return 'failed'
      const current = Buffer.from(files.get(name)).toString('utf8')
      if (current !== expected) return 'conflict'
      files.delete(name)
      return 'removed'
    },
    async scanPage(cursor, limit) {
      const all = names()
      const offset = Number(cursor || 0)
      const slice = all.slice(offset, offset + limit)
      return {
        items: slice.map(name => ({
          name,
          relativePath: name,
          isFile: true,
          size: files.get(name).length,
          mtime: 0,
          classification: classifications.get(name) ?? 'local',
        })),
        nextCursor: offset + limit < all.length ? String(offset + limit) : null,
        skipped: 0,
        total: all.length,
      }
    },
    async stat(name) {
      const value = files.get(name)
      if (!value) return null
      return {
        name,
        path: `/external-root/lxmusic/${name}`,
        size: oversized.has(name) ? 9_000_001 : value.length,
        isFile: true,
        isDirectory: false,
        mtime: 0,
        classification: classifications.get(name) ?? 'local',
      }
    },
    async removeItems(names) {
      for (const name of names) files.delete(name)
    },
    async moveItems() {},
    async compareItem() { return false },
    async release() {},
  }
  return access
}

test('source archive scan accepts valid local/unknown scripts and skips placeholder, invalid and oversized files', async() => {
  const loader = createLoader()
  const { scanArchivedSourceScripts, getSourceArchiveFileName } = loader.load('src/core/mediaLibrary/sourceArchive.ts')
  const script = '/*\n * @name archive_fish\n * @version 1.0.0\n */\nconsole.log("source")'
  const files = new Map([
    ['fish.js', script],
    ['unknown.js', '\uFEFF/*\n * @name unknown_source\n */\nconsole.log("unknown")'],
    ['placeholder.js', script],
    ['invalid.js', 'console.log("not a source")'],
    ['license.js', '/* Copyright 2026 Example */\nconsole.log("license")'],
    ['notes.txt', script],
    ['large.js', script],
    ['lx-source-tampered-000000000000.js', script],
  ])
  const access = makeAccess({
    files,
    classifications: new Map([['unknown.js', 'unknown'], ['placeholder.js', 'placeholder']]),
    oversized: new Set(['large.js']),
  })

  const scripts = await scanArchivedSourceScripts(access)
  assert.deepEqual([...scripts].map(item => item.fileName), ['fish.js', 'unknown.js'])
  assert.equal(scripts[1].script.startsWith('/*'), true)
  const fileName = getSourceArchiveFileName({ id: 'u1', name: 'Fish Music' }, script)
  assert.match(fileName, /^lx-source-Fish_Music-[0-9a-f]{12}\.js$/)
  assert.equal(fileName, getSourceArchiveFileName({ id: 'u1', name: 'Fish Music' }, script))
})

test('owned source archive writes and removals never overwrite or delete a conflicting user file', async() => {
  const loader = createLoader()
  const {
    getSourceArchiveFileName,
    removeOwnedSourceArchive,
    removeOwnedSourceArchiveByHash,
    writeOwnedSourceArchive,
  } = loader.load('src/core/mediaLibrary/sourceArchive.ts')
  const sha = loader.load('src/utils/sha256.ts')
  const info = { id: 'u1', name: 'Fish Music' }
  const script = '/*\n * @name Fish\n */\nconsole.log("owned")'
  const fileName = getSourceArchiveFileName(info, script)
  const modified = '/*\n * @name Fish\n */\nconsole.log("user-edited")'
  const files = new Map([[fileName, modified]])
  const writes = []
  const access = makeAccess({ files, writes })

  assert.equal(await writeOwnedSourceArchive(access, info, script), 'conflict')
  assert.equal(Buffer.from(files.get(fileName)).toString('utf8'), modified)
  assert.equal(await removeOwnedSourceArchive(access, info, script), 'conflict')
  assert.equal(files.has(fileName), true)
  assert.equal(await removeOwnedSourceArchiveByHash(access, fileName, sha.sha256Hex(script)), 'conflict')
  assert.equal(files.has(fileName), true)
  assert.equal(writes.length, 0)

  const racingFiles = new Map()
  const racingAccess = makeAccess({ files: racingFiles, writes })
  racingAccess.writeTextIfAbsent = async(name) => {
    racingFiles.set(name, Buffer.from(modified))
    return 'conflict'
  }
  assert.equal(await writeOwnedSourceArchive(racingAccess, info, script), 'conflict')
  assert.equal(Buffer.from(racingFiles.get(fileName)).toString('utf8'), modified)

  racingFiles.set(fileName, script)
  racingAccess.removeTextIfEquals = async(name) => {
    racingFiles.set(name, Buffer.from(modified))
    return 'conflict'
  }
  assert.equal(await removeOwnedSourceArchive(racingAccess, info, script), 'conflict')
  assert.equal(Buffer.from(racingFiles.get(fileName)).toString('utf8'), modified)

  files.set(fileName, script)
  assert.equal(await writeOwnedSourceArchive(access, info, script), 'unchanged')
  assert.equal(await removeOwnedSourceArchive(access, info, script), 'removed')
  assert.equal(files.has(fileName), false)

  const failing = {
    async readText() { throw new Error('provider unavailable') },
    async writeTextAtomic() { throw new Error('must not write') },
    async writeTextIfAbsent() { throw new Error('must not write') },
    async removeTextIfEquals() { throw new Error('must not remove') },
    async removeItems() { throw new Error('must not remove') },
  }
  assert.equal(await writeOwnedSourceArchive(failing, info, script), 'failed')
  assert.equal(await removeOwnedSourceArchive(failing, info, script), 'failed')
  assert.equal(await removeOwnedSourceArchiveByHash(failing, fileName, sha.sha256Hex(script)), 'failed')

  const placeholderAccess = makeAccess({
    files: new Map([[fileName, script]]),
    classifications: new Map([[fileName, 'placeholder']]),
  })
  let placeholderReads = 0
  placeholderAccess.readText = async() => {
    placeholderReads++
    throw new Error('placeholder must not be read')
  }
  assert.equal(await writeOwnedSourceArchive(placeholderAccess, info, script), 'conflict')
  assert.equal(await removeOwnedSourceArchiveByHash(placeholderAccess, fileName, sha.sha256Hex(script)), 'failed')
  assert.equal(placeholderReads, 0)
})

test('external source sync restores scripts before audio scanning and backfills imported scripts', async() => {
  const imports = []
  const pendingRemoved = []
  const infos = [{ id: 'u1', name: 'Fish Music', sourceHash: undefined }]
  const storedScripts = new Map([['u1', '/*\n * @name stored\n */\nconsole.log("stored")']])
  const loader = createLoader({
    '@/core/userApi': {
      MAX_USER_API_COUNT: 20,
      enqueueUserApiOperation: async operation => await operation(),
      importUserApiInQueue: async(script, options) => {
        imports.push({ script, options })
        return { id: 'u-imported', name: 'Incoming' }
      },
    },
    '@/core/mediaLibrary/sourceArchiveState': {
      getPendingSourceArchiveRemovals: async() => [],
      removePendingSourceArchiveRemoval: async fileName => { pendingRemoved.push(fileName) },
    },
    '@/utils/data': {
      getUserApiList: async() => infos,
      getUserApiScript: async id => storedScripts.get(id) ?? null,
    },
  })
  const { getSourceArchiveFileName } = loader.load('src/core/mediaLibrary/sourceArchive.ts')
  const { syncExternalSourceScripts } = loader.load('src/core/sourceSync.ts')
  const files = new Map([['incoming.js', '/*\n * @name incoming\n */\nconsole.log("incoming")']])
  const writes = []
  const access = makeAccess({ files, writes })

  await syncExternalSourceScripts(access, { scan: true })
  assert.equal(imports.length, 1)
  assert.equal(imports[0].options.archive, false)
  const archivedName = getSourceArchiveFileName(infos[0], storedScripts.get('u1'))
  assert.equal(files.has(archivedName), true)
  assert.equal(writes.length, 1)

  await syncExternalSourceScripts(access, { scan: false })
  assert.equal(imports.length, 1)
  assert.equal(writes.length, 1)
  assert.deepEqual(pendingRemoved, [])
})

test('external source sync surfaces import and pending cleanup failures so first sync can retry', async() => {
  const loader = createLoader({
    '@/core/userApi': {
      MAX_USER_API_COUNT: 20,
      enqueueUserApiOperation: async operation => await operation(),
      importUserApiInQueue: async() => { throw new Error('storage write failed') },
    },
    '@/core/mediaLibrary/sourceArchiveState': {
      getPendingSourceArchiveRemovals: async() => [],
      removePendingSourceArchiveRemoval: async() => {},
    },
    '@/utils/data': {
      getUserApiList: async() => [],
      getUserApiScript: async() => null,
    },
  })
  const { syncExternalSourceScripts } = loader.load('src/core/sourceSync.ts')
  const files = new Map([['incoming.js', '/*\n * @name incoming\n */\nconsole.log("incoming")']])
  await assert.rejects(syncExternalSourceScripts(makeAccess({ files }), { scan: true }), /storage write failed/)

  const pendingLoader = createLoader({
    '@/core/userApi': {
      MAX_USER_API_COUNT: 20,
      enqueueUserApiOperation: async operation => await operation(),
      importUserApiInQueue: async() => { throw new Error('unexpected import') },
    },
    '@/core/mediaLibrary/sourceArchiveState': {
      getPendingSourceArchiveRemovals: async() => [{
        fileName: 'lx-source-fish-0324d943d430.js',
        sourceHash: '0'.repeat(64),
      }],
      removePendingSourceArchiveRemoval: async() => {},
    },
    '@/utils/data': {
      getUserApiList: async() => [],
      getUserApiScript: async() => null,
    },
  })
  const { syncExternalSourceScripts: syncPending } = pendingLoader.load('src/core/sourceSync.ts')
  const failingAccess = makeAccess({
    files: new Map([['lx-source-fish-0324d943d430.js', Buffer.from('script')]]),
  })
  failingAccess.readText = async() => { throw new Error('provider read failed') }
  await assert.rejects(syncPending(failingAccess, { scan: false }), /Pending source archive cleanup failed/)
})

test('user API import deduplicates and mirrors scripts to the download archive; removal cleans the archive', async() => {
  const state = { list: [] }
  let infos = [{ id: 'u1', name: 'Fish', sourceHash: undefined }]
  const scripts = new Map([['u1', '/*\n * @name Fish\n */\nconsole.log("old")']])
  const added = []
  const archived = []
  const removed = []
  const pendingAdded = []
  const pendingRemoved = []
  let removeResult = 'removed'
  const loader = createLoader({
    '@/store/userApi': {
      state,
      action: {
        setStatus() {},
        setUserApiList(list) { state.list = list },
        addUserApi(info) { state.list.push(info) },
        setUserApiAllowShowUpdateAlert() {},
      },
    },
    '@/utils/data': {
      getUserApiList: async() => [...infos],
      getUserApiScript: async id => scripts.get(id) ?? null,
      addUserApi: async script => {
        const info = { id: `new-${added.length}`, name: 'Fish', sourceHash: 'new-hash', allowShowUpdateAlert: true, description: '', author: '', homepage: '', version: '' }
        infos = [...infos, info]
        scripts.set(info.id, script)
        added.push(script)
        return info
      },
      removeUserApi: async ids => {
        infos = infos.filter(info => !ids.includes(info.id))
        for (const id of ids) scripts.delete(id)
        return [...infos]
      },
      setUserApiAllowShowUpdateAlert: async() => {},
    },
    '@/utils/nativeModules/userApi': { destroy() {}, loadScript() {} },
    '@/utils/log': { log: { info() {}, warn() {}, error() {} } },
    './mediaLibrary/sourceArchiveExternal': {
      archiveSourceScript: async(info, script) => { archived.push([info.id, script]); return 'written' },
      removeArchivedSourceScript: async(info, script) => { removed.push([info.id, script]); return removeResult },
    },
    './mediaLibrary/sourceArchiveState': {
      addPendingSourceArchiveRemoval: async(fileName, sourceHash) => { pendingAdded.push([fileName, sourceHash]) },
      removePendingSourceArchiveRemoval: async fileName => { pendingRemoved.push(fileName) },
    },
  })
  const api = loader.load('src/core/userApi.ts')

  const oldScript = scripts.get('u1')
  await api.importUserApi(oldScript)
  assert.equal(added.length, 0)
  assert.deepEqual(archived, [['u1', oldScript]])

  const newScript = '/*\n * @name Fish\n */\nconsole.log("new")'
  const info = await api.importUserApi(newScript)
  assert.equal(added.length, 1)
  assert.equal(info.id, 'new-0')
  assert.deepEqual(archived.at(-1), ['new-0', newScript])

  await api.removeUserApi(['u1', 'new-0'])
  assert.deepEqual(removed.map(item => item[0]).sort(), ['new-0', 'u1'])
  assert.equal(state.list.length, 0)
  assert.deepEqual(pendingAdded, [])
  assert.equal(pendingRemoved.length, 2)

  await api.importUserApi(newScript)
  removeResult = 'failed'
  await api.removeUserApi(['new-1'])
  assert.equal(pendingAdded.length, 1)
  assert.match(pendingAdded[0][0], /^lx-source-Fish-[0-9a-f]{12}\.js$/)
  assert.match(pendingAdded[0][1], /^[0-9a-f]{64}$/)
})

test('concurrent user API imports are serialized and add the same script once', async() => {
  const state = { list: [] }
  let infos = []
  const scripts = new Map()
  let addCalls = 0
  const sha = createLoader().load('src/utils/sha256.ts')
  const loader = createLoader({
    '@/store/userApi': {
      state,
      action: {
        setStatus() {},
        setUserApiList(list) { state.list = list },
        addUserApi(info) { state.list.push(info) },
        setUserApiAllowShowUpdateAlert() {},
      },
    },
    '@/utils/data': {
      getUserApiList: async() => [...infos],
      getUserApiScript: async id => scripts.get(id) ?? null,
      addUserApi: async script => {
        addCalls++
        await new Promise(resolve => setImmediate(resolve))
        const info = { id: `new-${addCalls}`, name: 'Fish', sourceHash: sha.sha256Hex(script), allowShowUpdateAlert: true, description: '', author: '', homepage: '', version: '' }
        infos = [...infos, info]
        scripts.set(info.id, script)
        return info
      },
      removeUserApi: async ids => {
        infos = infos.filter(info => !ids.includes(info.id))
        return [...infos]
      },
      setUserApiAllowShowUpdateAlert: async() => {},
    },
    '@/utils/nativeModules/userApi': { destroy() {}, loadScript() {} },
    '@/utils/log': { log: { info() {}, warn() {}, error() {} } },
    './mediaLibrary/sourceArchiveExternal': {
      archiveSourceScript: async() => 'written',
      removeArchivedSourceScript: async() => 'removed',
    },
    './mediaLibrary/sourceArchiveState': {
      addPendingSourceArchiveRemoval: async() => {},
      removePendingSourceArchiveRemoval: async() => {},
    },
  })
  const api = loader.load('src/core/userApi.ts')
  const script = '/*\n * @name Concurrent\n */\nconsole.log("same")'
  const [first, second] = await Promise.all([
    api.importUserApi(script),
    api.importUserApi(script),
  ])
  assert.equal(addCalls, 1)
  assert.equal(first.id, second.id)
  assert.equal(state.list.length, 1)
})

test('selecting a user API is serialized with removal so no orphan archive is recreated', async() => {
  const state = { list: [{ id: 'u1', name: 'Fish', sourceHash: 'hash' }] }
  let infos = [...state.list]
  const scripts = new Map([['u1', '/*\n * @name Fish\n */\nconsole.log("old")']])
  const order = []
  const loader = createLoader({
    '@/store/userApi': {
      state,
      action: {
        setStatus() {},
        setUserApiList(list) { state.list = list },
        addUserApi(info) { state.list.push(info) },
        setUserApiAllowShowUpdateAlert() {},
      },
    },
    '@/utils/data': {
      getUserApiList: async() => [...infos],
      getUserApiScript: async id => {
        await new Promise(resolve => setImmediate(resolve))
        return scripts.get(id) ?? null
      },
      addUserApi: async() => { throw new Error('unexpected add') },
      removeUserApi: async ids => {
        infos = infos.filter(info => !ids.includes(info.id))
        for (const id of ids) scripts.delete(id)
        return [...infos]
      },
      setUserApiAllowShowUpdateAlert: async() => {},
    },
    '@/utils/nativeModules/userApi': { destroy() {}, loadScript() { order.push('load') } },
    '@/utils/log': { log: { info() {}, warn() {}, error() {} } },
    './mediaLibrary/sourceArchiveExternal': {
      archiveSourceScript: async() => { order.push('archive'); return 'written' },
      removeArchivedSourceScript: async() => { order.push('remove'); return 'removed' },
    },
    './mediaLibrary/sourceArchiveState': {
      addPendingSourceArchiveRemoval: async() => {},
      removePendingSourceArchiveRemoval: async() => {},
    },
  })
  const api = loader.load('src/core/userApi.ts')
  await Promise.all([
    api.setUserApi('u1'),
    api.removeUserApi(['u1']),
  ])
  assert.deepEqual(order, ['load', 'archive', 'remove'])
  assert.equal(state.list.length, 0)
})

test('switching from a custom source to a built-in source is serialized with async source loading', async() => {
  const calls = []
  const state = { list: [{ id: 'user_api_u1', name: 'Fish', sourceHash: 'hash' }] }
  const scripts = new Map([['user_api_u1', '/*\n * @name Fish\n */\nconsole.log("old")']])
  const settingState = { setting: { 'common.apiSource': '' } }
  const loader = createLoader({
    '@/store/userApi': {
      state,
      action: {
        setStatus() {},
        setUserApiList(list) { state.list = list },
        addUserApi(info) { state.list.push(info) },
        setUserApiAllowShowUpdateAlert() {},
      },
    },
    '@/utils/data': {
      getUserApiList: async() => [...state.list],
      getUserApiScript: async id => {
        await new Promise(resolve => setImmediate(resolve))
        return scripts.get(id) ?? null
      },
      addUserApi: async() => { throw new Error('unexpected add') },
      removeUserApi: async() => [...state.list],
      setUserApiAllowShowUpdateAlert: async() => {},
    },
    '@/utils/nativeModules/userApi': {
      destroy() { calls.push('destroy') },
      loadScript(info) { calls.push(`load:${info.id}`) },
    },
    '@/utils/log': { log: { info() {}, warn() {}, error() {} } },
    '@/utils/musicSdk': { supportQuality: { kw: ['128k'] } },
    '@/utils/musicSdk/api-source-info': [{ id: 'kw', disabled: false }],
    '@/store/setting/state': settingState,
    './common': {
      updateSetting(settings) {
        Object.assign(settingState.setting, settings)
        calls.push(`setting:${settings['common.apiSource']}`)
      },
    },
    './mediaLibrary/sourceArchiveExternal': {
      archiveSourceScript: async() => { calls.push('archive'); return 'written' },
      removeArchivedSourceScript: async() => 'removed',
    },
    './mediaLibrary/sourceArchiveState': {
      addPendingSourceArchiveRemoval: async() => {},
      removePendingSourceArchiveRemoval: async() => {},
    },
  }, {
    lx: { qualityList: {}, apiInitPromise: [Promise.resolve(), true, () => {}] },
    requestAnimationFrame: callback => callback(),
    state_event: { apiSourceUpdated(id) { calls.push(`event:${id}`) } },
  })
  const { setApiSource } = loader.load('src/core/apiSource.ts')
  setApiSource('user_api_u1')
  setApiSource('kw')
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(calls.indexOf('destroy') > calls.indexOf('load:user_api_u1'), true)
  assert.equal(calls.at(-1), 'event:kw')
  assert.equal(settingState.setting['common.apiSource'], 'kw')
})
