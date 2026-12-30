const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const test = require('node:test')
const ts = require('typescript')

const root = path.join(__dirname, '..')
const normalize = value => value.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '') || '/'
const dirname = value => value.slice(0, value.lastIndexOf('/')) || '/'
const basename = value => value.split('/').at(-1)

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
      if (request.startsWith('.')) return loadAbsolute(path.resolve(dirname(resolvedPath), request))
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

class MemoryFs {
  constructor() {
    this.files = new Map()
    this.directories = new Set(['/'])
    this.freeBytes = 1024 * 1024 * 1024
  }

  normalize(path) {
    return normalize(path)
  }

  ensureParent(path) {
    let current = ''
    for (const part of dirname(normalize(path)).split('/').filter(Boolean)) {
      current += `/${part}`
      this.directories.add(current)
    }
  }

  async getSandboxLibraryRoot(savePath) {
    return normalize(savePath || '/sandbox/download/lxmusic')
  }

  async getAppSupportRoot() {
    return '/app-support/lxmusic'
  }

  async getOnlineCacheRoot() {
    return '/cache/lxmusic/online'
  }

  async exists(path) {
    const target = normalize(path)
    return this.files.has(target) || this.directories.has(target)
  }

  async stat(path) {
    const target = normalize(path)
    const file = this.files.get(target)
    if (file) {
      return { name: basename(target), path: target, size: file.bytes.length, isFile: true, isDirectory: false, mtime: file.mtime }
    }
    if (this.directories.has(target)) {
      return { name: basename(target), path: target, size: 0, isFile: false, isDirectory: true, mtime: 0 }
    }
    throw new Error(`ENOENT: ${target}`)
  }

  async mkdirp(path) {
    const target = normalize(path)
    const parts = target.split('/').filter(Boolean)
    let current = ''
    for (const part of parts) {
      current += `/${part}`
      this.directories.add(current)
    }
  }

  putBytes(path, bytes, mtime = Date.now()) {
    const target = normalize(path)
    this.ensureParent(target)
    this.files.set(target, { bytes: Uint8Array.from(bytes), mtime })
  }

  putText(path, value, mtime = Date.now()) {
    this.putBytes(path, Buffer.from(value), mtime)
  }

  async readText(path) {
    const file = this.files.get(normalize(path))
    return file ? Buffer.from(file.bytes).toString('utf8') : null
  }

  async writeText(path, value) {
    this.putText(path, value)
  }

  async readPrefix(path, maxBytes) {
    const file = this.files.get(normalize(path))
    if (!file) throw new Error(`ENOENT: ${path}`)
    return file.bytes.slice(0, maxBytes)
  }

  async move(source, target) {
    const from = normalize(source)
    const to = normalize(target)
    const file = this.files.get(from)
    if (!file) throw new Error(`ENOENT: ${from}`)
    if (await this.exists(to)) throw new Error(`EEXIST: ${to}`)
    this.ensureParent(to)
    this.files.delete(from)
    this.files.set(to, file)
  }

  async copy(source, target) {
    const from = normalize(source)
    const to = normalize(target)
    const file = this.files.get(from)
    if (!file) throw new Error(`ENOENT: ${from}`)
    if (await this.exists(to)) throw new Error(`EEXIST: ${to}`)
    this.putBytes(to, file.bytes, file.mtime)
  }

  async unlink(path) {
    const target = normalize(path)
    this.files.delete(target)
    this.directories.delete(target)
    for (const file of [...this.files.keys()]) {
      if (file.startsWith(`${target}/`)) this.files.delete(file)
    }
    for (const dir of [...this.directories]) {
      if (dir.startsWith(`${target}/`)) this.directories.delete(dir)
    }
  }

  async readDir(path) {
    const dir = normalize(path)
    const result = []
    for (const file of this.files.keys()) {
      if (dirname(file) === dir) {
        const info = this.files.get(file)
        result.push({ name: basename(file), path: file, size: info.bytes.length, isFile: true, isDirectory: false, mtime: info.mtime })
      }
    }
    for (const child of this.directories) {
      if (child !== dir && dirname(child) === dir) {
        result.push({ name: basename(child), path: child, size: 0, isFile: false, isDirectory: true, mtime: 0 })
      }
    }
    return result
  }

  async getAvailableBytes() {
    return this.freeBytes
  }
}

class NodeMediaFs {
  constructor(root) {
    this.root = root
  }

  resolve(value) {
    return path.isAbsolute(value) ? value : path.join(this.root, value)
  }

  async getSandboxLibraryRoot(savePath) {
    return normalize(this.resolve(savePath || 'sandbox/download/lxmusic'))
  }

  async getAppSupportRoot() {
    return normalize(this.resolve('app-support/lxmusic'))
  }

  async getOnlineCacheRoot() {
    return normalize(this.resolve('cache/lxmusic/online'))
  }

  async exists(value) {
    return fs.existsSync(this.resolve(value))
  }

  async stat(value) {
    const target = this.resolve(value)
    const info = fs.statSync(target)
    return {
      name: path.basename(target),
      path: normalize(target),
      size: info.isFile() ? info.size : 0,
      isFile: info.isFile(),
      isDirectory: info.isDirectory(),
      mtime: info.mtimeMs,
    }
  }

  async mkdirp(value) {
    fs.mkdirSync(this.resolve(value), { recursive: true })
  }

  async readText(value) {
    try {
      return fs.readFileSync(this.resolve(value), 'utf8')
    } catch (error) {
      if (error?.code === 'ENOENT') return null
      throw error
    }
  }

  async writeText(value, text) {
    const target = this.resolve(value)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, text, 'utf8')
  }

  async readPrefix(value, maxBytes) {
    return fs.readFileSync(this.resolve(value)).subarray(0, maxBytes)
  }

  async move(source, target) {
    const from = this.resolve(source)
    const to = this.resolve(target)
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.renameSync(from, to)
  }

  async copy(source, target) {
    const to = this.resolve(target)
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.copyFileSync(this.resolve(source), to)
  }

  async unlink(value) {
    fs.rmSync(this.resolve(value), { recursive: true, force: true })
  }

  async readDir(value) {
    const directory = this.resolve(value)
    if (!fs.existsSync(directory)) return []
    return fs.readdirSync(directory).map(name => {
      const target = path.join(directory, name)
      const info = fs.statSync(target)
      return {
        name,
        path: normalize(target),
        size: info.isFile() ? info.size : 0,
        isFile: info.isFile(),
        isDirectory: info.isDirectory(),
        mtime: info.mtimeMs,
      }
    })
  }

  async getAvailableBytes() {
    return 1024 * 1024 * 1024
  }
}

class MemoryStore {
  constructor() {
    this.values = new Map()
  }

  async read(name) {
    return this.values.has(name) ? JSON.parse(this.values.get(name)) : null
  }

  async write(name, value) {
    this.values.set(name, JSON.stringify(value))
  }

  async remove(name) {
    this.values.delete(name)
  }
}

class FakeExternalBackend {
  constructor(fs, options = {}) {
    this.fs = fs
    this.configured = options.configured === true
    this.available = options.available === true
    this.rootPath = '/external-root'
    this.appRootPath = `${this.rootPath}/lxmusic`
    this.displayName = 'External'
    this.rootId = 'root-1'
    this.scanCalls = 0
    this.beginCalls = 0
    this.releaseCalls = 0
    this.readPaths = []
    this.classifications = new Map(options.classifications ?? [])
    this.failMove = false
    this.scanGate = null
    this.crashAfterMoves = null
  }

  status() {
    return {
      configured: this.configured,
      available: this.available,
      stale: false,
      displayName: this.displayName,
      pathHint: this.rootPath,
      rootId: this.rootId,
    }
  }

  async getStatus() {
    return this.status()
  }

  async chooseRoot() {
    this.configured = true
    this.available = true
    await this.fs.mkdirp(this.appRootPath)
    return this.status()
  }

  async beginAccess() {
    if (!this.configured || !this.available) throw new Error('root unavailable')
    this.beginCalls++
    const fs = this.fs
    const backend = this
    return {
      rootPath: backend.rootPath,
      appRootPath: backend.appRootPath,
      displayName: backend.displayName,
      rootId: backend.rootId,
      async readText(relativePath) {
        backend.readPaths.push(relativePath)
        return fs.readText(`${backend.appRootPath}/${relativePath}`)
      },
      async writeTextAtomic(relativePath, value) {
        return fs.writeText(`${backend.appRootPath}/${relativePath}`, value)
      },
      async writeTextIfAbsent(relativePath, value) {
        const target = `${backend.appRootPath}/${relativePath}`
        if (await fs.exists(target)) {
          const current = await fs.readText(target)
          return current === value ? 'unchanged' : 'conflict'
        }
        await fs.writeText(target, value)
        return 'written'
      },
      async removeTextIfEquals(relativePath, expectedValue) {
        const target = `${backend.appRootPath}/${relativePath}`
        if (!await fs.exists(target)) return 'absent'
        const current = await fs.readText(target)
        if (current !== expectedValue) return 'conflict'
        await fs.unlink(target)
        return 'removed'
      },
      async scanPage(cursor, limit) {
        backend.scanCalls++
        if (backend.scanGate) await backend.scanGate
        const all = (await fs.readDir(backend.appRootPath)).filter(item => item.isFile).sort((a, b) => a.name.localeCompare(b.name))
        const offset = Number(cursor || 0)
        const slice = all.slice(offset, offset + limit)
        let skipped = 0
        const items = slice.map(item => {
          const classification = backend.classifications.get(item.name) ?? 'local'
          if (classification !== 'local') skipped++
          return {
            name: item.name,
            relativePath: item.name,
            isFile: true,
            size: item.size,
            mtime: item.mtime,
            classification,
          }
        })
        return {
          items,
          nextCursor: offset + limit < all.length ? String(offset + limit) : null,
          skipped,
          total: all.length,
        }
      },
      async moveItems(items, mode) {
        if (backend.crashAfterMoves != null) {
          const crashAfter = backend.crashAfterMoves
          backend.crashAfterMoves = null
          if (crashAfter === 0) {
            const error = new Error('simulated process crash')
            error.simulatedProcessCrash = true
            throw error
          }
          for (let index = 0; index < items.length; index++) {
            const item = items[index]
            const target = `${backend.appRootPath}/${item.destinationRelativePath}`
            if (mode === 'copy') await fs.copy(item.sourcePath, target)
            else await fs.move(item.sourcePath, target)
            if (index + 1 === crashAfter) {
              const error = new Error('simulated process crash')
              error.simulatedProcessCrash = true
              throw error
            }
          }
        }
        if (backend.failMove) throw new Error('move failed')
        const done = []
        try {
          for (const item of items) {
            const target = `${backend.appRootPath}/${item.destinationRelativePath}`
            if (mode === 'copy') await fs.copy(item.sourcePath, target)
            else await fs.move(item.sourcePath, target)
            done.push({ ...item, target, mode })
          }
        } catch (error) {
          for (const item of done.reverse()) {
            await fs.unlink(item.target).catch(() => {})
            if (item.mode === 'move') {
              await fs.copy(item.target, item.sourcePath).catch(() => {})
            }
          }
          throw error
        }
      },
      async removeItems(relativePaths) {
        for (const relativePath of relativePaths) await fs.unlink(`${backend.appRootPath}/${relativePath}`)
      },
      async stat(relativePath) {
        const stat = await fs.stat(`${backend.appRootPath}/${relativePath}`).catch(() => null)
        if (!stat) return null
        return {
          ...stat,
          classification: backend.classifications.get(relativePath) ?? 'local',
        }
      },
      async compareItem(relativePath, sourcePath) {
        const target = fs.files.get(`${backend.appRootPath}/${relativePath}`)
        const source = fs.files.get(normalize(sourcePath))
        if (!target || !source) return false
        return Buffer.from(target.bytes).equals(Buffer.from(source.bytes))
      },
      async release() { backend.releaseCalls++ },
    }
  }
}

const bytes = (length, fill = 0) => Array.from({ length }, (_, index) => index === 0 ? fill : index % 251)
const tick = () => new Promise(resolve => setImmediate(resolve))

function validMp3(length = 256) {
  const data = new Uint8Array(length)
  data.set(Buffer.from('ID3'))
  for (let index = 3; index < data.length; index++) data[index] = index * 17 & 0xff
  return data
}

function validFlac(length = 256) {
  const data = new Uint8Array(length)
  data.set(Buffer.from('fLaC'))
  data[4] = 0x80
  data[5] = 0
  data[6] = 0
  data[7] = 34
  data[18] = 0x0a
  data[19] = 0xc4
  data[20] = 0x42
  data[21] = 0xf0
  data[22] = 0
  data[23] = 0
  data[24] = 0xac
  data[25] = 0x44
  return data
}

function createEnvironment(options = {}) {
  const memoryFs = new MemoryFs()
  const store = new MemoryStore()
  const external = new FakeExternalBackend(memoryFs, options.external)
  let keepCopy = options.keepCopy === true
  const loader = createLoader({
    '@/utils/fs': { extname: value => value.lastIndexOf('.') > 0 ? value.substring(value.lastIndexOf('.') + 1) : '' },
  })
  const { ManualLibrary } = loader.load('src/core/mediaLibrary/manualLibrary.ts')
  const { OnlineCache } = loader.load('src/core/mediaLibrary/onlineCache.ts')
  const { ContentRepository } = loader.load('src/core/mediaLibrary/contentRepository.ts')
  const { getCanonicalTransferCoordinator } = loader.load('src/core/mediaLibrary/transferCoordinator.ts')
  const manual = new ManualLibrary({
    fs: memoryFs,
    localStore: store,
    external,
    getSavePath: () => '/sandbox/download/lxmusic',
    keepSandboxCopy: () => keepCopy,
    syncExternalSources: options.syncExternalSources,
    now: () => 1_700_000_000_000,
  })
  const cache = new OnlineCache({
    fs: memoryFs,
    localStore: store,
    getLimitBytes: options.getLimitBytes ?? (() => 1024 * 1024),
    now: () => 1_700_000_000_000,
  })
  const repository = new ContentRepository(manual, cache)
  return {
    memoryFs,
    store,
    external,
    manual,
    cache,
    repository,
    ManualLibrary,
    coordinator: getCanonicalTransferCoordinator(),
    setKeepCopy(value) { keepCopy = value },
  }
}

const identity = (quality = 'flac', musicId = '42') => ({ source: 'kw', musicId, quality })
const song = (musicId = '42') => ({ source: 'kw', id: musicId, name: 'Song', singer: 'Singer', meta: { albumName: 'Album' } })
const metadata = { name: 'Song', singer: 'Singer', albumName: 'Album' }

async function stageAudio(env, options = {}) {
  const id = options.identity ?? identity()
  const ext = options.ext ?? 'flac'
  const staging = await env.manual.createStagingDownload({
    baseName: options.baseName ?? 'Song - Singer',
    extension: ext,
    identityKey: `${id.source}:${id.musicId}:${id.quality}`,
  })
  env.memoryFs.putBytes(staging.partPath, ext === 'flac' ? validFlac() : validMp3())
  await env.manual.finalizeStagedAudio(staging)
  await env.manual.writeStagingIdentity(staging, id, metadata, id.quality)
  return { staging, id }
}

test('canonical identity, SHA-256 keys and sidecar lyric names remain exact', () => {
  const loader = createLoader({
    '@/utils/fs': { extname: value => value.lastIndexOf('.') > 0 ? value.substring(value.lastIndexOf('.') + 1) : '' },
  })
  const sha = loader.load('src/utils/sha256.ts')
  const identityModule = loader.load('src/core/mediaLibrary/identity.ts')
  assert.equal(sha.sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  assert.equal(sha.sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assert.equal(sha.sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'), '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1')
  assert.equal(identityModule.getCanonicalKey(song(), 'flac'), 'kw:42:flac')
  const cd = identityModule.createSidecarGroup('Song.flac', 'kw:42:flac')
  const hires = identityModule.createSidecarGroup('Song.flac', 'kw:42:flac24bit')
  assert.notEqual(cd.lyric, hires.lyric)
  assert.equal(identityModule.getCacheRelativePath('kw:42:flac', 'flac').split('/')[1].length, 69)
})

test('real file store recovery handles crashes between both index renames', async(t) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lx-media-store-'))
  t.after(() => fs.rmSync(tempRoot, { recursive: true, force: true }))
  const loader = createLoader({
    '@/utils/fs': { extname: value => value.lastIndexOf('.') > 0 ? value.substring(value.lastIndexOf('.') + 1) : '' },
  })
  const { FileJsonDocumentStore } = loader.load('src/core/mediaLibrary/fileStore.ts')
  const { OnlineCache } = loader.load('src/core/mediaLibrary/onlineCache.ts')
  const { ManualLibrary } = loader.load('src/core/mediaLibrary/manualLibrary.ts')
  const identityModule = loader.load('src/core/mediaLibrary/identity.ts')
  const nodeFs = new NodeMediaFs(tempRoot)
  const storeDirectory = await nodeFs.getAppSupportRoot()
  const target = `${storeDirectory}/index.json`
  const backup = `${target}.bak`
  const temporary = `${target}.tmp-crash`

  const initialStore = new FileJsonDocumentStore(nodeFs, storeDirectory)
  await initialStore.write('index.json', { revision: 'old' })
  fs.renameSync(target, backup)
  fs.writeFileSync(temporary, JSON.stringify({ revision: 'new' }), 'utf8')

  const recoveredStore = new FileJsonDocumentStore(nodeFs, storeDirectory)
  assert.equal((await recoveredStore.read('index.json')).revision, 'new')
  assert.equal(JSON.parse(fs.readFileSync(target, 'utf8')).revision, 'new')
  assert.equal(fs.existsSync(backup), false)
  assert.equal(fs.existsSync(temporary), false)

  fs.renameSync(target, backup)
  fs.writeFileSync(temporary, '{broken', 'utf8')
  const rollbackStore = new FileJsonDocumentStore(nodeFs, storeDirectory)
  assert.equal((await rollbackStore.read('index.json')).revision, 'new')
  assert.equal(fs.existsSync(backup), false)
  assert.equal(fs.existsSync(temporary), false)

  const cacheIdentity = identity('flac', '77')
  const cacheKey = identityModule.getCanonicalKeyFromIdentity(cacheIdentity)
  const relativePath = identityModule.getCacheRelativePath(cacheKey, 'flac')
  const cacheFile = `${await nodeFs.getOnlineCacheRoot()}/${relativePath}`
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true })
  fs.writeFileSync(cacheFile, Buffer.from(validFlac()))
  const cacheManifest = {
    schemaVersion: 1,
    updatedAt: 2,
    entries: [{
      key: cacheKey,
      identity: cacheIdentity,
      relativePath,
      ext: 'flac',
      size: 256,
      completedAt: 2,
      lastAccessedAt: 2,
      version: 1,
    }],
  }
  await initialStore.write('online-cache-v1.json', { schemaVersion: 1, updatedAt: 1, entries: [] })
  const cacheTarget = `${storeDirectory}/online-cache-v1.json`
  fs.renameSync(cacheTarget, `${cacheTarget}.bak`)
  fs.writeFileSync(`${cacheTarget}.tmp-crash`, JSON.stringify(cacheManifest), 'utf8')
  const cache = new OnlineCache({
    fs: nodeFs,
    localStore: new FileJsonDocumentStore(nodeFs, storeDirectory),
    getLimitBytes: () => 1024 * 1024,
  })
  await cache.initialize()
  assert.equal(fs.existsSync(cacheFile), true)
  assert.equal((await cache.getUsage()).entryCount, 1)

  const sandboxRoot = await nodeFs.getSandboxLibraryRoot()
  const audioName = 'Fallback.flac'
  await nodeFs.mkdirp(sandboxRoot)
  fs.writeFileSync(`${sandboxRoot}/${audioName}`, Buffer.from(validFlac()))
  const fallbackIdentity = identity('flac', '88')
  const fallbackKey = identityModule.getCanonicalKeyFromIdentity(fallbackIdentity)
  const metadataName = `${audioName}.lxmeta.json`
  fs.writeFileSync(`${sandboxRoot}/${metadataName}`, identityModule.encodeMediaSidecarMetadata({
    schemaVersion: 1,
    name: 'Fallback',
    singer: 'Singer',
    albumName: 'Album',
    identity: fallbackIdentity,
    key: fallbackKey,
  }))
  const manualManifest = {
    schemaVersion: 1,
    entries: [{
      id: `manual:${fallbackKey}`,
      identity: fallbackIdentity,
      key: fallbackKey,
      layer: 'sandbox',
      availability: 'available',
      relativePath: audioName,
      name: 'Fallback',
      singer: 'Singer',
      albumName: 'Album',
      ext: 'flac',
      size: 256,
      mtime: 2,
      requestedQuality: 'flac',
      actualQuality: 'flac',
      createdAt: 1,
      completedAt: 1,
      lastAccessedAt: 1,
      sidecars: { metadata: metadataName },
      status: 'fallback-pending-publish',
      legacy: false,
    }],
  }
  await initialStore.write('manual-library-v1.json', { schemaVersion: 1, entries: [] })
  const manualTarget = `${storeDirectory}/manual-library-v1.json`
  fs.renameSync(manualTarget, `${manualTarget}.bak`)
  fs.writeFileSync(`${manualTarget}.tmp-crash`, JSON.stringify(manualManifest), 'utf8')
  const manual = new ManualLibrary({
    fs: nodeFs,
    localStore: new FileJsonDocumentStore(nodeFs, storeDirectory),
    external: null,
    getSavePath: () => sandboxRoot,
  })
  await manual.initialize()
  assert.equal(manual.getEntryById(`manual:${fallbackKey}`)?.status, 'fallback-pending-publish')
  assert.equal(manual.getUsage().fallbackCount, 1)

  const stagingDirectory = `${sandboxRoot}/.lxmusic/staging/corrupt-journal`
  fs.mkdirSync(stagingDirectory, { recursive: true })
  fs.writeFileSync(`${stagingDirectory}/protected.flac`, Buffer.from(validFlac()))
  fs.writeFileSync(`${storeDirectory}/publication-journal-v1.json`, '{broken', 'utf8')
  const protectedManual = new ManualLibrary({
    fs: nodeFs,
    localStore: new FileJsonDocumentStore(nodeFs, storeDirectory),
    external: null,
    getSavePath: () => sandboxRoot,
  })
  await protectedManual.initialize()
  assert.equal(fs.existsSync(`${stagingDirectory}/protected.flac`), true)
})

test('manual publish moves the whole sidecar group to the external root', async() => {
  const env = createEnvironment({ external: { configured: true, available: true } })
  const { staging, id } = await stageAudio(env)
  env.memoryFs.putText(`${staging.directory}/${staging.sidecarGroup.lyric}`, '[00:00]Lyric')
  const entry = await env.manual.publishStaging(staging, id, metadata)

  assert.equal(entry.layer, 'external')
  assert.equal(entry.status, 'complete')
  assert.equal(await env.memoryFs.exists(`/external-root/lxmusic/${entry.relativePath}`), true)
  assert.equal(await env.memoryFs.exists(`/sandbox/download/lxmusic/${entry.relativePath}`), false)
  assert.equal(await env.memoryFs.exists(`/external-root/lxmusic/${entry.sidecars.lyric}`), true)
  const manifest = JSON.parse(await env.memoryFs.readText('/external-root/lxmusic/.lxmusic/manifest-v1.json'))
  assert.equal(manifest.schemaVersion, 1)
  assert.equal(manifest.entries.length, 1)
  const sidecar = JSON.parse(await env.memoryFs.readText(`/external-root/lxmusic/${entry.sidecars.metadata}`))
  assert.equal(sidecar.identity.quality, 'flac')
  assert.equal(sidecar.sidecarGroup.lyric, entry.sidecars.lyric)
})

test('external publish journal recovers a complete sidecar group after every move boundary', async() => {
  for (let crashAfter = 0; crashAfter <= 4; crashAfter++) {
    const env = createEnvironment({ external: { configured: true, available: true } })
    const { staging, id } = await stageAudio(env)
    const coverName = `${staging.audioFileName}.lxcover.jpg`
    const lyricName = staging.sidecarGroup.lyric
    env.memoryFs.putText(`${staging.directory}/${lyricName}`, '[00:00]Lyric')
    env.memoryFs.putText(`${staging.directory}/${coverName}`, 'cover')
    env.external.crashAfterMoves = crashAfter

    await assert.rejects(env.manual.publishStaging(staging, id, metadata), /simulated process crash/)
    await env.manual.releaseStaging(staging)
    assert.ok(await env.store.read('publication-journal-v1.json'))
    assert.equal(await env.memoryFs.exists(staging.directory), true)

    const restarted = new env.ManualLibrary({
      fs: env.memoryFs,
      localStore: env.store,
      external: env.external,
      getSavePath: () => '/sandbox/download/lxmusic',
      keepSandboxCopy: () => false,
      now: () => 1_700_000_000_000,
    })
    await restarted.initialize()
    await restarted.waitForPendingRefresh()
    const entry = restarted.getEntryById(`manual:${id.source}:${id.musicId}:${id.quality}`)
    assert.equal(entry?.layer, 'external')
    assert.equal(entry?.status, 'complete')
    assert.equal(entry?.sidecars.lyric, lyricName)
    assert.deepEqual([...entry.sidecars.covers], [coverName])
    for (const name of [entry.relativePath, entry.sidecars.metadata, lyricName, coverName]) {
      assert.equal(await env.memoryFs.exists(`/external-root/lxmusic/${name}`), true, `crash boundary ${crashAfter}: ${name}`)
    }
    assert.equal(await env.memoryFs.exists(staging.directory), false)
    assert.equal(await env.store.read('publication-journal-v1.json'), null)
  }
})

test('external publish recovery completes optional sandbox copies after interruption', async() => {
  const env = createEnvironment({
    external: { configured: true, available: true },
    keepCopy: true,
  })
  const { staging, id } = await stageAudio(env)
  env.memoryFs.putText(`${staging.directory}/${staging.sidecarGroup.lyric}`, '[00:00]Lyric')
  env.external.crashAfterMoves = 2
  await assert.rejects(env.manual.publishStaging(staging, id, metadata), /simulated process crash/)
  const partialSandboxCopy = `/sandbox/download/lxmusic/${staging.audioFileName}`
  env.memoryFs.putBytes(partialSandboxCopy, new Uint8Array([1, 2, 3]))

  const restarted = new env.ManualLibrary({
    fs: env.memoryFs,
    localStore: env.store,
    external: env.external,
    getSavePath: () => '/sandbox/download/lxmusic',
    keepSandboxCopy: () => true,
    now: () => 1_700_000_000_000,
  })
  await restarted.initialize()
  await restarted.waitForPendingRefresh()
  const entry = restarted.getEntryById(`manual:${id.source}:${id.musicId}:${id.quality}`)
  assert.equal(entry?.layer, 'external')
  assert.equal(entry?.sandboxCopyPath, entry?.relativePath)
  for (const name of [entry.relativePath, entry.sidecars.metadata, entry.sidecars.lyric]) {
    assert.equal(await env.memoryFs.exists(`/external-root/lxmusic/${name}`), true)
    assert.equal(await env.memoryFs.exists(`/sandbox/download/lxmusic/${name}`), true)
  }
  assert.equal(await env.memoryFs.stat(partialSandboxCopy).then(stat => stat.size), 256)
})

test('optional sandbox copy failure removes a half-written target before completing external publish', async() => {
  const env = createEnvironment({
    external: { configured: true, available: true },
    keepCopy: true,
  })
  const { staging, id } = await stageAudio(env)
  const originalCopy = env.memoryFs.copy.bind(env.memoryFs)
  let injected = false
  env.memoryFs.copy = async(source, target) => {
    if (!injected && target.startsWith('/sandbox/download/lxmusic/')) {
      injected = true
      env.memoryFs.putBytes(target, new Uint8Array([1, 2, 3]))
      throw new Error('simulated partial sandbox copy')
    }
    return await originalCopy(source, target)
  }

  const entry = await env.manual.publishStaging(staging, id, metadata)
  assert.equal(entry.layer, 'external')
  assert.equal(entry.status, 'complete')
  assert.equal(entry.sandboxCopyPath, undefined)
  assert.equal(await env.memoryFs.exists(`/external-root/lxmusic/${entry.relativePath}`), true)
  assert.equal(await env.memoryFs.exists(`/sandbox/download/lxmusic/${entry.relativePath}`), false)
  assert.equal(await env.store.read('publication-journal-v1.json'), null)
})

test('external publish recovery cleans a partial target before completing from staging', async() => {
  const env = createEnvironment({ external: { configured: true, available: true } })
  const { staging, id } = await stageAudio(env)
  env.external.crashAfterMoves = 0
  await assert.rejects(env.manual.publishStaging(staging, id, metadata), /simulated process crash/)
  env.memoryFs.putBytes(`/external-root/lxmusic/${staging.audioFileName}`, new Uint8Array([1, 2, 3]))

  const restarted = new env.ManualLibrary({
    fs: env.memoryFs,
    localStore: env.store,
    external: env.external,
    getSavePath: () => '/sandbox/download/lxmusic',
    now: () => 1_700_000_000_000,
  })
  await restarted.initialize()
  await restarted.waitForPendingRefresh()
  const entry = restarted.getEntryById(`manual:${id.source}:${id.musicId}:${id.quality}`)
  assert.equal(entry?.layer, 'external')
  assert.equal(await env.memoryFs.stat(`/external-root/lxmusic/${staging.audioFileName}`).then(stat => stat.size), 256)
  assert.equal(await env.store.read('publication-journal-v1.json'), null)
})

test('external publish recovery preserves journal and staging when targets are not local', async() => {
  for (const size of [3, 256]) {
    const env = createEnvironment({ external: { configured: true, available: true } })
    const { staging, id } = await stageAudio(env)
    env.external.crashAfterMoves = 0
    await assert.rejects(env.manual.publishStaging(staging, id, metadata), /simulated process crash/)
    const targetPath = `/external-root/lxmusic/${staging.audioFileName}`
    env.memoryFs.putBytes(targetPath, new Uint8Array(size).fill(7))
    env.external.classifications.set(staging.audioFileName, 'placeholder')

    const restarted = new env.ManualLibrary({
      fs: env.memoryFs,
      localStore: env.store,
      external: env.external,
      getSavePath: () => '/sandbox/download/lxmusic',
      now: () => 1_700_000_000_000,
    })
    await restarted.initialize()
    await restarted.waitForPendingRefresh()
    assert.equal(restarted.getEntryById(`manual:${id.source}:${id.musicId}:${id.quality}`), null)
    assert.equal(await env.memoryFs.stat(targetPath).then(stat => stat.size), size)
    assert.equal(await env.memoryFs.exists(staging.directory), true)
    assert.ok(await env.store.read('publication-journal-v1.json'))
  }
})

test('manual library keeps staging untouched when the publication journal cannot be read', async() => {
  const env = createEnvironment()
  const stagingDirectory = '/sandbox/download/lxmusic/.lxmusic/staging/preserved'
  env.memoryFs.putBytes(`${stagingDirectory}/song.flac`, validFlac())
  const failingStore = {
    async read(name) {
      if (name === 'publication-journal-v1.json') throw new Error('journal read failure')
      return env.store.read(name)
    },
    async write(name, value) { return env.store.write(name, value) },
    async remove(name) { return env.store.remove(name) },
  }
  const manual = new env.ManualLibrary({
    fs: env.memoryFs,
    localStore: failingStore,
    external: null,
    getSavePath: () => '/sandbox/download/lxmusic',
    now: () => 1_700_000_000_000,
  })
  await manual.initialize()
  assert.equal(await env.memoryFs.exists(`${stagingDirectory}/song.flac`), true)
})

test('startup does not block on an external provider scan', async() => {
  const env = createEnvironment({ external: { configured: true, available: true } })
  await env.memoryFs.mkdirp(env.external.appRootPath)
  env.memoryFs.putBytes('/external-root/lxmusic/Local.mp3', validMp3())
  let releaseScan
  env.external.scanGate = new Promise(resolve => { releaseScan = resolve })
  const initialized = env.manual.initialize()
  assert.equal(await Promise.race([
    initialized.then(() => true),
    new Promise(resolve => setTimeout(() => resolve(false), 20)),
  ]), true)
  assert.equal(env.manual.getEntries().length, 0)
  releaseScan()
  await env.manual.waitForPendingRefresh()
  assert.equal(env.external.scanCalls, 1)
  assert.equal(env.manual.getEntries()[0].relativePath, 'Local.mp3')
})

test('external source sync runs before the first audio scan and on explicit rescans', async() => {
  const events = []
  let env
  env = createEnvironment({
    external: { configured: true, available: true },
    syncExternalSources: async(access, options) => {
      events.push({ scan: options.scan, audioScans: env.external.scanCalls, rootId: access.rootId })
    },
  })
  await env.memoryFs.mkdirp(env.external.appRootPath)
  env.memoryFs.putBytes('/external-root/lxmusic/Local.mp3', validMp3())

  await env.manual.initialize()
  await env.manual.waitForPendingRefresh()
  assert.deepEqual(events, [{ scan: true, audioScans: 0, rootId: 'root-1' }])
  assert.equal(env.external.scanCalls, 1)

  await env.manual.refreshExternal(false, false)
  assert.equal(events.at(-1).scan, false)
  assert.equal(events.at(-1).audioScans, 1)

  await env.manual.refreshIndex(false)
  assert.equal(events.at(-1).scan, true)
  assert.equal(env.external.scanCalls, 2)

  env.external.rootId = 'root-2'
  await env.manual.refreshExternal(false, false)
  assert.deepEqual(events.at(-1), { scan: true, audioScans: 2, rootId: 'root-2' })
})

test('external failure falls back to sandbox and a later authorization publishes once', async() => {
  const env = createEnvironment({ external: { configured: false, available: false } })
  const { staging, id } = await stageAudio(env)
  const entry = await env.manual.publishStaging(staging, id, metadata)
  assert.equal(entry.layer, 'sandbox')
  assert.equal(entry.status, 'fallback-pending-publish')
  assert.equal(await env.memoryFs.exists(`/sandbox/download/lxmusic/${entry.relativePath}`), true)

  env.external.configured = true
  env.external.available = true
  await env.memoryFs.mkdirp(env.external.appRootPath)
  assert.equal(await env.manual.retryPendingPublishing(), 1)
  const published = env.manual.getEntryById(entry.id)
  assert.equal(published.layer, 'external')
  assert.equal(published.status, 'complete')
  assert.equal(await env.memoryFs.exists(`/sandbox/download/lxmusic/${entry.relativePath}`), false)
  assert.equal(await env.memoryFs.exists(`/external-root/lxmusic/${entry.relativePath}`), true)
})

test('optional sandbox copy is doubled storage and removal cleans both owners', async() => {
  const env = createEnvironment({ external: { configured: true, available: true }, keepCopy: true })
  const { staging, id } = await stageAudio(env)
  const entry = await env.manual.publishStaging(staging, id, metadata)
  assert.equal(entry.layer, 'external')
  assert.equal(entry.sandboxCopyPath, entry.relativePath)
  assert.equal(await env.memoryFs.exists(`/external-root/lxmusic/${entry.relativePath}`), true)
  assert.equal(await env.memoryFs.exists(`/sandbox/download/lxmusic/${entry.relativePath}`), true)
  assert.equal(env.manual.getUsage().sandboxCopyBytes, entry.size)

  await env.manual.removeEntry(entry.id)
  assert.equal(await env.memoryFs.exists(`/external-root/lxmusic/${entry.relativePath}`), false)
  assert.equal(await env.memoryFs.exists(`/sandbox/download/lxmusic/${entry.relativePath}`), false)
})

test('manual entry removal is blocked while a playback lease is active', async() => {
  const env = createEnvironment({ external: { configured: true, available: true } })
  const { staging, id } = await stageAudio(env)
  const entry = await env.manual.publishStaging(staging, id, metadata)
  const lease = await env.manual.acquireEntryLease(entry.id)
  assert.ok(lease)

  await assert.rejects(
    () => env.manual.removeEntry(entry.id),
    /The item is currently playing/,
  )
  assert.ok(env.manual.getEntryById(entry.id))
  assert.equal(await env.memoryFs.exists(`/external-root/lxmusic/${entry.relativePath}`), true)

  lease.release()
  await env.manual.removeEntry(entry.id)
  assert.equal(env.manual.getEntryById(entry.id), null)
  assert.equal(await env.memoryFs.exists(`/external-root/lxmusic/${entry.relativePath}`), false)
})

test('a fallback publish recovers when the external target already exists', async() => {
  const env = createEnvironment({ external: { configured: false, available: false } })
  const { staging, id } = await stageAudio(env)
  const pending = await env.manual.publishStaging(staging, id, metadata)
  assert.equal(pending.status, 'fallback-pending-publish')

  await env.memoryFs.mkdirp(env.external.appRootPath)
  for (const file of (await env.memoryFs.readDir('/sandbox/download/lxmusic')).filter(item => item.isFile)) {
    env.memoryFs.putBytes(`/external-root/lxmusic/${file.name}`, await env.memoryFs.readPrefix(file.path, file.size))
  }
  env.external.configured = true
  env.external.available = true
  assert.equal(await env.manual.retryPendingPublishing(), 1)
  const recovered = env.manual.getEntryById(pending.id)
  assert.equal(recovered.layer, 'external')
  assert.equal(await env.memoryFs.exists(`/sandbox/download/lxmusic/${pending.relativePath}`), false)
})

test('fallback recovery completes missing sidecars before deleting sandbox copies', async() => {
  const env = createEnvironment({ external: { configured: false, available: false } })
  const { staging, id } = await stageAudio(env)
  env.memoryFs.putText(`${staging.directory}/${staging.sidecarGroup.lyric}`, '[00:00]Lyric')
  const pending = await env.manual.publishStaging(staging, id, metadata)
  assert.ok(pending.sidecars.lyric)

  await env.memoryFs.mkdirp(env.external.appRootPath)
  for (const file of (await env.memoryFs.readDir('/sandbox/download/lxmusic')).filter(item => item.isFile)) {
    if (file.name === pending.sidecars.lyric) continue
    env.memoryFs.putBytes(`/external-root/lxmusic/${file.name}`, await env.memoryFs.readPrefix(file.path, file.size))
  }
  env.external.configured = true
  env.external.available = true
  env.external.failMove = true
  assert.equal(await env.manual.retryPendingPublishing(), 0)
  assert.equal(await env.memoryFs.exists(`/sandbox/download/lxmusic/${pending.sidecars.lyric}`), true)

  env.external.failMove = false
  assert.equal(await env.manual.retryPendingPublishing(), 1)
  assert.equal(await env.memoryFs.exists(`/external-root/lxmusic/${pending.sidecars.lyric}`), true)
  assert.equal(await env.memoryFs.exists(`/sandbox/download/lxmusic/${pending.sidecars.lyric}`), false)
})

test('fallback recovery completes when the audio was moved before the process stopped', async() => {
  const env = createEnvironment({ external: { configured: false, available: false } })
  const { staging, id } = await stageAudio(env)
  const pending = await env.manual.publishStaging(staging, id, metadata)

  await env.memoryFs.mkdirp(env.external.appRootPath)
  for (const file of (await env.memoryFs.readDir('/sandbox/download/lxmusic')).filter(item => item.isFile)) {
    env.memoryFs.putBytes(`/external-root/lxmusic/${file.name}`, await env.memoryFs.readPrefix(file.path, file.size))
    await env.memoryFs.unlink(file.path)
  }
  env.external.configured = true
  env.external.available = true
  assert.equal(await env.manual.retryPendingPublishing(), 1)
  const recovered = env.manual.getEntryById(pending.id)
  assert.equal(recovered.layer, 'external')
  assert.equal(recovered.status, 'complete')
  assert.equal(await env.memoryFs.exists(`/external-root/lxmusic/${pending.relativePath}`), true)
})

test('legacy files play from local paths without inventing an online identity', async() => {
  const env = createEnvironment()
  const rootPath = '/sandbox/download/lxmusic'
  env.memoryFs.putBytes(`${rootPath}/Old Song.mp3`, validMp3())
  env.memoryFs.putText(`${rootPath}/Old Song.mp3.lxmeta.json`, JSON.stringify({ name: 'Old Song', singer: 'Artist', albumName: 'Album' }))
  await env.manual.initialize()
  const entry = env.manual.getEntries().find(item => item.relativePath === 'Old Song.mp3')
  assert.equal(entry.legacy, true)
  assert.equal(entry.identity, null)
  assert.equal(entry.name, 'Old Song')
  assert.equal(entry.singer, 'Artist')
  assert.equal(await env.manual.resolveByIdentity(identity('320k', '42')), null)
  const lease = await env.manual.resolveByPath(`${rootPath}/Old Song.mp3`)
  assert.ok(lease)
  assert.equal(lease.origin, 'manual-sandbox')
  lease.release()
  lease.release()
})

test('local-path miss releases the external security-scope token', async() => {
  const env = createEnvironment({ external: { configured: true, available: true } })
  const { staging, id } = await stageAudio(env)
  await env.manual.publishStaging(staging, id, metadata)
  const begins = env.external.beginCalls
  const releases = env.external.releaseCalls
  assert.equal(await env.manual.resolveByPath('/unmanaged/local-song.mp3'), null)
  assert.equal(env.external.beginCalls, begins + 1)
  assert.equal(env.external.releaseCalls, releases + 1)
})

test('manual library startup removes abandoned staging directories without touching downloads', async() => {
  const env = createEnvironment()
  env.memoryFs.putBytes('/sandbox/download/lxmusic/Keep.mp3', validMp3())
  env.memoryFs.putBytes('/sandbox/download/lxmusic/.lxmusic/staging/crashed/Song.mp3.part', validMp3())
  await env.manual.initialize()
  assert.equal(await env.memoryFs.exists('/sandbox/download/lxmusic/.lxmusic/staging/crashed/Song.mp3.part'), false)
  assert.equal(await env.memoryFs.exists('/sandbox/download/lxmusic/Keep.mp3'), true)
})

test('external manifest is preferred until it is corrupt; scan never reads audio content', async() => {
  const env = createEnvironment({ external: { configured: true, available: true } })
  await env.memoryFs.mkdirp(env.external.appRootPath)
  env.memoryFs.putBytes('/external-root/lxmusic/Song.mp3', validMp3())
  env.memoryFs.putText('/external-root/lxmusic/Song.mp3.lxmeta.json', JSON.stringify({
    schemaVersion: 1,
    name: 'Song',
    singer: 'Singer',
    albumName: 'Album',
    identity: identity('320k'),
    key: 'kw:42:320k',
  }))
  env.memoryFs.putText('/external-root/lxmusic/.lxmusic/manifest-v1.json', JSON.stringify({
    schemaVersion: 1,
    updatedAt: 1,
    entries: [{
      id: 'manual:kw:42:320k',
      identity: identity('320k'),
      key: 'kw:42:320k',
      layer: 'external',
      availability: 'available',
      relativePath: 'Song.mp3',
      name: 'Song',
      singer: 'Singer',
      albumName: 'Album',
      ext: 'mp3',
      size: 256,
      mtime: 1,
      requestedQuality: '320k',
      actualQuality: '320k',
      createdAt: 1,
      completedAt: 1,
      lastAccessedAt: 1,
      sidecars: { metadata: 'Song.mp3.lxmeta.json' },
      status: 'complete',
      legacy: false,
    }],
  }))
  await env.manual.initialize()
  await env.manual.waitForPendingRefresh()
  assert.equal(env.external.scanCalls, 0)
  env.memoryFs.putText('/external-root/lxmusic/.lxmusic/manifest-v1.json', '{broken')
  env.external.readPaths.length = 0
  await env.manual.refreshExternal(false)
  assert.equal(env.external.scanCalls, 1)
  assert.deepEqual(env.external.readPaths, ['.lxmusic/manifest-v1.json', 'Song.mp3.lxmeta.json'])
})

test('placeholder and unknown provider files stay unindexed during automatic scans', async() => {
  const env = createEnvironment({
    external: {
      configured: true,
      available: true,
      classifications: [['Cloud.mp3', 'placeholder'], ['Provider.mp3', 'unknown']],
    },
  })
  await env.memoryFs.mkdirp(env.external.appRootPath)
  env.memoryFs.putBytes('/external-root/lxmusic/Cloud.mp3', validMp3())
  env.memoryFs.putBytes('/external-root/lxmusic/Provider.mp3', validMp3())
  env.memoryFs.putBytes('/external-root/lxmusic/Local.mp3', validMp3())
  await env.manual.initialize()
  await env.manual.waitForPendingRefresh()
  const entries = env.manual.getEntries()
  assert.equal(entries.length, 1)
  assert.equal(entries[0].relativePath, 'Local.mp3')
  assert.equal(env.external.readPaths.some(value => value.endsWith('.mp3')), false)
  assert.equal(env.manual.getScanProgress().skipped, 2)

  await env.manual.refreshExternal(true, true)
  const explicit = env.manual.getEntries()
  assert.ok(explicit.some(entry => entry.relativePath === 'Provider.mp3'))
  assert.equal(explicit.some(entry => entry.relativePath === 'Cloud.mp3'), false)
})

test('manifest-backed external files are reclassified before any playback lease is returned', async() => {
  const env = createEnvironment({ external: { configured: true, available: true } })
  await env.memoryFs.mkdirp(env.external.appRootPath)
  env.memoryFs.putBytes('/external-root/lxmusic/Cloud.flac', validFlac())
  env.memoryFs.putText('/external-root/lxmusic/Cloud.flac.lxmeta.json', JSON.stringify({
    schemaVersion: 1,
    name: 'Cloud',
    singer: 'Singer',
    albumName: 'Album',
    identity: identity('flac'),
    key: 'kw:42:flac',
  }))
  env.memoryFs.putText('/external-root/lxmusic/.lxmusic/manifest-v1.json', JSON.stringify({
    schemaVersion: 1,
    updatedAt: 1,
    entries: [{
      id: 'manual:kw:42:flac',
      identity: identity('flac'),
      key: 'kw:42:flac',
      layer: 'external',
      availability: 'available',
      relativePath: 'Cloud.flac',
      name: 'Cloud',
      singer: 'Singer',
      albumName: 'Album',
      ext: 'flac',
      size: 256,
      mtime: 1,
      requestedQuality: 'flac',
      actualQuality: 'flac',
      createdAt: 1,
      completedAt: 1,
      lastAccessedAt: 1,
      sidecars: { metadata: 'Cloud.flac.lxmeta.json' },
      status: 'complete',
      legacy: false,
    }],
  }))
  await env.manual.initialize()
  await env.manual.waitForPendingRefresh()
  assert.equal(env.external.scanCalls, 0)

  env.external.classifications.set('Cloud.flac', 'placeholder')
  env.external.readPaths.length = 0
  const releases = env.external.releaseCalls
  assert.equal(await env.manual.resolveByIdentity(identity('flac')), null)
  assert.equal(await env.manual.acquireEntryLease('manual:kw:42:flac'), null)
  assert.equal(env.external.releaseCalls, releases + 2)
  assert.equal(env.external.readPaths.some(value => value.endsWith('.flac')), false)
})

test('online cache enforces LRU, single-flight, active leases and cache-only cleanup', async() => {
  let limit = 100
  const env = createEnvironment({ getLimitBytes: () => limit })
  await env.manual.initialize()
  await env.cache.initialize()
  const first = await env.cache.reserveWrite({ identity: identity('flac', '1'), extension: 'flac', expectedSize: 60 })
  assert.ok(first)
  const duplicate = await env.cache.reserveWrite({ identity: identity('flac', '1'), extension: 'flac', expectedSize: 60 })
  assert.equal(duplicate, null)
  env.memoryFs.putBytes(first.finalPath, bytes(60))
  assert.ok(await env.cache.commitWrite(first.key, 60))

  const second = await env.cache.reserveWrite({ identity: identity('flac', '2'), extension: 'flac', expectedSize: 60 })
  assert.ok(second)
  assert.equal(await env.memoryFs.exists(first.finalPath), false)
  env.memoryFs.putBytes(second.finalPath, bytes(60))
  assert.ok(await env.cache.commitWrite(second.key, 60))

  const lease = await env.cache.acquire(identity('flac', '2'))
  assert.ok(lease)
  const blocked = await env.cache.reserveWrite({ identity: identity('flac', '3'), extension: 'flac', expectedSize: 60 })
  assert.equal(blocked, null)
  await env.cache.clear()
  assert.equal(await env.memoryFs.exists(second.finalPath), true)
  lease.release()
  await new Promise(resolve => setImmediate(resolve))
  await env.cache.clear()
  assert.equal(await env.memoryFs.exists(second.finalPath), false)

  await env.memoryFs.mkdirp('/sandbox/download/lxmusic')
  env.memoryFs.putBytes('/sandbox/download/lxmusic/Manual.flac', validFlac())
  limit = 50
  await env.cache.enforceLimit()
  assert.equal(await env.memoryFs.exists('/sandbox/download/lxmusic/Manual.flac'), true)
  limit = 0
  assert.equal(await env.cache.reserveWrite({ identity: identity('flac', '4'), extension: 'flac', expectedSize: 10 }), null)
})

test('online cache reservation is atomic across concurrent same-key and capacity requests', async() => {
  const env = createEnvironment({ getLimitBytes: () => 100 })
  await env.cache.initialize()
  const gates = []
  env.memoryFs.getAvailableBytes = () => new Promise(resolve => {
    gates.push(() => resolve(1024 * 1024 * 1024))
  })

  const first = env.cache.reserveWrite({ identity: identity('flac', 'same'), extension: 'flac', expectedSize: 60 })
  const duplicate = env.cache.reserveWrite({ identity: identity('flac', 'same'), extension: 'flac', expectedSize: 60 })
  await tick()
  assert.equal(gates.length, 1)
  gates.shift()()
  const [reserved, rejected] = await Promise.all([first, duplicate])
  assert.ok(reserved)
  assert.equal(rejected, null)
  await env.cache.abortWrite(reserved.key)

  const left = env.cache.reserveWrite({ identity: identity('flac', 'left'), extension: 'flac', expectedSize: 60 })
  const right = env.cache.reserveWrite({ identity: identity('flac', 'right'), extension: 'flac', expectedSize: 60 })
  await tick()
  assert.equal(gates.length, 1)
  gates.shift()()
  await tick()
  assert.equal(gates.length, 1)
  gates.shift()()
  const [leftPlan, rightPlan] = await Promise.all([left, right])
  assert.ok(leftPlan)
  assert.equal(rightPlan, null)
})

test('online cache commit and reserve cannot jointly exceed the configured limit', async() => {
  const env = createEnvironment({ getLimitBytes: () => 100 })
  await env.cache.initialize()
  const first = await env.cache.reserveWrite({ identity: identity('flac', 'a'), extension: 'flac', expectedSize: 60 })
  const second = await env.cache.reserveWrite({ identity: identity('flac', 'b'), extension: 'flac', expectedSize: 40 })
  assert.ok(first)
  assert.ok(second)
  env.memoryFs.putBytes(first.finalPath, bytes(60))

  const originalStat = env.memoryFs.stat.bind(env.memoryFs)
  let releaseCommit
  let commitWaiting = false
  env.memoryFs.stat = async(path) => {
    if (path === first.finalPath && !commitWaiting) {
      commitWaiting = true
      await new Promise(resolve => { releaseCommit = resolve })
    }
    return await originalStat(path)
  }

  const committing = env.cache.commitWrite(first.key, 60)
  await tick()
  assert.equal(commitWaiting, true)
  let thirdSettled = false
  const third = env.cache.reserveWrite({ identity: identity('flac', 'c'), extension: 'flac', expectedSize: 60 })
    .then((value) => {
      thirdSettled = true
      return value
    })
  await tick()
  assert.equal(thirdSettled, false)
  releaseCommit()
  const [committed, thirdPlan] = await Promise.all([committing, third])
  assert.ok(committed)
  const usage = await env.cache.getUsage()
  assert.ok(usage.usedBytes + usage.reservedBytes <= 100)
  if (!thirdPlan) assert.equal(usage.usedBytes + usage.reservedBytes, 100)
})

test('online cache limit enforcement waits for an active commit and trims the committed entry', async() => {
  let limit = 100
  const env = createEnvironment({ getLimitBytes: () => limit })
  await env.cache.initialize()
  const plan = await env.cache.reserveWrite({ identity: identity('flac', 'shrink'), extension: 'flac', expectedSize: 80 })
  env.memoryFs.putBytes(plan.finalPath, bytes(80))

  const originalWrite = env.store.write.bind(env.store)
  let releasePersist
  let commitPersisting = false
  const persistGate = new Promise(resolve => { releasePersist = resolve })
  env.store.write = async(name, value) => {
    if (name === 'online-cache-v1.json' && !commitPersisting) {
      commitPersisting = true
      await persistGate
    }
    return await originalWrite(name, value)
  }

  const committing = env.cache.commitWrite(plan.key, 80)
  while (!commitPersisting) await tick()
  limit = 50
  let enforcementSettled = false
  const enforcing = env.cache.enforceLimit().then(() => { enforcementSettled = true })
  await tick()
  assert.equal(enforcementSettled, false)
  releasePersist()
  await Promise.all([committing, enforcing])
  const usage = await env.cache.getUsage()
  assert.equal(usage.usedBytes, 0)
  assert.equal(usage.entryCount, 0)
})

test('online cache revalidates a new reservation when the limit shrinks during setup', async() => {
  let limit = 100
  const env = createEnvironment({ getLimitBytes: () => limit })
  await env.cache.initialize()
  const originalMkdirp = env.memoryFs.mkdirp.bind(env.memoryFs)
  let releaseMkdir
  let waiting = false
  env.memoryFs.mkdirp = async(path) => {
    if (!waiting && path.startsWith('/cache/lxmusic/online/')) {
      waiting = true
      await new Promise(resolve => { releaseMkdir = resolve })
    }
    return await originalMkdirp(path)
  }

  const reserving = env.cache.reserveWrite({ identity: identity('flac', 'shrink-race'), extension: 'flac', expectedSize: 80 })
  while (!waiting) await tick()
  limit = 50
  const enforcing = env.cache.enforceLimit()
  releaseMkdir()
  const [plan] = await Promise.all([reserving, enforcing])
  assert.equal(plan, null)
  const usage = await env.cache.getUsage()
  assert.equal(usage.reservedBytes, 0)
  assert.ok(usage.usedBytes + usage.reservedBytes <= 50)
})

test('online cache startup removes partial and orphan files and repairs system-cleared entries', async() => {
  const env = createEnvironment({ getLimitBytes: () => 1024 })
  await env.cache.initialize()
  const plan = await env.cache.reserveWrite({ identity: identity('flac', '8'), extension: 'flac', expectedSize: 128 })
  assert.ok(plan)
  env.memoryFs.putBytes(plan.finalPath, validFlac(128))
  assert.ok(await env.cache.commitWrite(plan.key, 128))
  env.memoryFs.putBytes('/cache/lxmusic/online/orphan.flac', validFlac())
  env.memoryFs.putBytes('/cache/lxmusic/online/partial.flac.part', validFlac())

  const loader = createLoader({
    '@/utils/fs': { extname: value => value.lastIndexOf('.') > 0 ? value.substring(value.lastIndexOf('.') + 1) : '' },
  })
  const { OnlineCache } = loader.load('src/core/mediaLibrary/onlineCache.ts')
  const cache = new OnlineCache({
    fs: env.memoryFs,
    localStore: env.store,
    getLimitBytes: () => 1024,
  })
  await cache.initialize()
  assert.equal(await env.memoryFs.exists('/cache/lxmusic/online/orphan.flac'), false)
  assert.equal(await env.memoryFs.exists('/cache/lxmusic/online/partial.flac.part'), false)
  assert.equal((await cache.getUsage()).entryCount, 1)

  await env.memoryFs.unlink(plan.finalPath)
  const cacheAfterSystemClear = new OnlineCache({
    fs: env.memoryFs,
    localStore: env.store,
    getLimitBytes: () => 1024,
  })
  await cacheAfterSystemClear.initialize()
  assert.equal((await cacheAfterSystemClear.getUsage()).entryCount, 0)
})

test('online cache pauses writes when the filesystem is low on free space', async() => {
  const env = createEnvironment({ getLimitBytes: () => 1024 * 1024 * 1024 })
  env.memoryFs.freeBytes = 64 * 1024 * 1024
  await env.cache.initialize()
  const plan = await env.cache.reserveWrite({ identity: identity('flac', 'low'), extension: 'flac', expectedSize: 1024 * 1024 })
  assert.equal(plan, null)
  assert.equal((await env.cache.getUsage()).lowSpace, true)
})

test('content repository resolves manual before cache and returns a releasable lease', async() => {
  const env = createEnvironment({ external: { configured: true, available: true }, getLimitBytes: () => 1024 })
  const cachePlan = await env.cache.reserveWrite({ identity: identity('flac', '99'), extension: 'flac', expectedSize: 128 })
  env.memoryFs.putBytes(cachePlan.finalPath, validFlac(128))
  await env.cache.commitWrite(cachePlan.key, 128)
  const fromCache = await env.repository.resolveOnline(song('99'), 'flac')
  assert.equal(fromCache.origin, 'online-cache')
  fromCache.release()

  const { staging, id } = await stageAudio(env, { identity: identity('flac', '99') })
  const manual = await env.manual.publishStaging(staging, id, metadata)
  const fromManual = await env.repository.resolveOnline(song('99'), 'flac')
  assert.equal(fromManual.origin, 'manual-external')
  assert.equal(fromManual.manualEntryId, manual.id)
  fromManual.release()
})

test('canonical-key coordination blocks manual downloads during remote playback while FLAC tees the same transfer', async() => {
  const env = createEnvironment({ external: { configured: true, available: true }, getLimitBytes: () => 1024 * 1024 })
  await env.repository.initialize()
  const remote = await env.repository.resolvePlayback(song('42'), 'flac', 'https://example.test/remote.flac')
  assert.equal(remote.type, 'remote')

  let manualAcquired = false
  const manualLease = env.coordinator.acquireManual('kw:42:flac').then((lease) => {
    manualAcquired = true
    return lease
  })
  await tick()
  assert.equal(manualAcquired, false)

  const cacheSession = await env.repository.reserveNativeFlacCache({ musicInfo: song('42'), quality: 'flac' })
  assert.ok(cacheSession)
  env.memoryFs.putBytes(cacheSession.config.finalPath, validFlac(128))
  assert.equal(await cacheSession.commit(128), true)
  await tick()
  assert.equal(manualAcquired, false)

  remote.lease.release()
  const lease = await manualLease
  assert.equal(manualAcquired, true)
  assert.equal(env.cache.hasEntry(identity('flac', '42')), true)
  lease.release()
})

test('canonical-key coordination makes remote playback wait for an active manual transfer', async() => {
  const env = createEnvironment({ external: { configured: true, available: true }, getLimitBytes: () => 1024 * 1024 })
  await env.repository.initialize()
  const manualLease = await env.coordinator.acquireManual('kw:43:flac')
  let resolved = false
  const playback = env.repository.resolvePlayback(song('43'), 'flac', 'https://example.test/remote.flac').then((result) => {
    resolved = true
    return result
  })
  await tick()
  assert.equal(resolved, false)
  manualLease.release()
  const result = await playback
  assert.equal(result.type, 'remote')
  result.lease.release()
})

test('remote playback claims are strict single-flight with explicit replacement handoff', async() => {
  const env = createEnvironment({ external: { configured: true, available: true }, getLimitBytes: () => 1024 * 1024 })
  await env.repository.initialize()
  const original = await env.repository.resolvePlayback(song('44'), 'flac', 'https://example.test/original.flac')
  assert.equal(original.type, 'remote')
  assert.equal(env.coordinator.tryAcquireRemote('kw:44:flac'), null)

  let independentResolved = false
  const independent = env.repository.resolvePlayback(song('44'), 'flac', 'https://example.test/other.flac')
  independent.then(() => { independentResolved = true })
  await tick()
  assert.equal(independentResolved, false)

  const replacement = await env.repository.resolvePlayback(
    song('44'),
    'flac',
    'https://example.test/replacement.flac',
    original.lease,
  )
  assert.equal(replacement.type, 'remote')
  assert.notEqual(replacement.lease.remoteToken, original.lease.remoteToken)
  original.lease.release()
  await tick()
  assert.equal(independentResolved, false)

  const restored = replacement.lease.rollback()
  assert.ok(restored)
  replacement.lease.release()
  await tick()
  assert.equal(independentResolved, false)
  restored.release()
  const resolved = await independent
  assert.equal(resolved.type, 'remote')
  resolved.lease.release()

  const committedOriginal = await env.repository.resolvePlayback(song('45'), 'flac', 'https://example.test/one.flac')
  const committedReplacement = await env.repository.resolvePlayback(
    song('45'),
    'flac',
    'https://example.test/two.flac',
    committedOriginal.lease,
  )
  assert.equal(committedReplacement.type, 'remote')
  committedOriginal.lease.release()
  assert.equal(env.coordinator.tryAcquireRemote('kw:45:flac'), null)
  committedReplacement.lease.release()
  const reacquired = env.coordinator.tryAcquireRemote('kw:45:flac')
  assert.ok(reacquired)
  reacquired.release()
})

test('cloud scan capability is explicitly disabled and defaults to unknown', async() => {
  const loader = createLoader({})
  const probe = loader.load('src/core/mediaLibrary/cloudProbe.ts')
  assert.equal(probe.FEATURE_SCAN_CLOUD_FILES, false)
  const instance = new probe.DisabledCloudAvailabilityProbe()
  assert.equal(await instance.getAvailability('Song.flac'), 'unknown')
})
