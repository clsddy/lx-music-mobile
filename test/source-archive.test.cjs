const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const test = require('node:test')
const ts = require('typescript')

const root = path.join(__dirname, '..')

function createLoader(overrides = {}) {
  const cache = new Map()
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
    ['notes.txt', script],
    ['large.js', script],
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

test('external source sync restores scripts before audio scanning and backfills imported scripts', async() => {
  const imports = []
  const infos = [{ id: 'u1', name: 'Fish Music', sourceHash: undefined }]
  const storedScripts = new Map([['u1', '/*\n * @name stored\n */\nconsole.log("stored")']])
  const loader = createLoader({
    '@/core/userApi': {
      importUserApi: async(script, options) => { imports.push({ script, options }) },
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
})

test('user API import deduplicates and mirrors scripts to the download archive; removal cleans the archive', async() => {
  const state = { list: [] }
  let infos = [{ id: 'u1', name: 'Fish', sourceHash: undefined }]
  const scripts = new Map([['u1', '/*\n * @name Fish\n */\nconsole.log("old")']])
  const added = []
  const archived = []
  const removed = []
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
      archiveSourceScript: async(info, script) => { archived.push([info.id, script]) },
      removeArchivedSourceScript: async(info, script) => { removed.push([info.id, script]) },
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
})
