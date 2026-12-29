const assert = require('node:assert/strict')
const fs = require('node:fs')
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
        return fs.stat(`${backend.appRootPath}/${relativePath}`).catch(() => null)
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
  const manual = new ManualLibrary({
    fs: memoryFs,
    localStore: store,
    external,
    getSavePath: () => '/sandbox/download/lxmusic',
    keepSandboxCopy: () => keepCopy,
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

test('canonical-key single-flight makes playback wait for manual and FLAC cache transfers', async() => {
  const env = createEnvironment({ external: { configured: true, available: true }, getLimitBytes: () => 1024 * 1024 })
  await env.repository.initialize()
  let finishManual
  env.repository.registerManualTransfer('kw:42:flac', new Promise(resolve => { finishManual = resolve }))
  let manualSettled = false
  const playbackDuringManual = env.repository.resolveOnline(song('42'), 'flac')
  playbackDuringManual.then(() => { manualSettled = true })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(manualSettled, false)
  const { staging, id } = await stageAudio(env, { identity: identity('flac', '42') })
  await env.manual.publishStaging(staging, id, metadata)
  finishManual()
  const manualLease = await playbackDuringManual
  assert.equal(manualLease.origin, 'manual-external')
  manualLease.release()

  const reservation = await env.cache.reserveWrite({
    identity: identity('flac', '77'),
    extension: 'flac',
    expectedSize: 128,
  })
  let cacheSettled = false
  const playbackDuringCacheWrite = env.repository.resolveOnline(song('77'), 'flac')
  playbackDuringCacheWrite.then(() => { cacheSettled = true })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(cacheSettled, false)
  env.memoryFs.putBytes(reservation.finalPath, validFlac(128))
  await env.cache.commitWrite(reservation.key, 128)
  const cacheLease = await playbackDuringCacheWrite
  assert.equal(cacheLease.origin, 'online-cache')
  cacheLease.release()
})

test('cloud scan capability is explicitly disabled and defaults to unknown', async() => {
  const loader = createLoader({})
  const probe = loader.load('src/core/mediaLibrary/cloudProbe.ts')
  assert.equal(probe.FEATURE_SCAN_CLOUD_FILES, false)
  const instance = new probe.DisabledCloudAvailabilityProbe()
  assert.equal(await instance.getAvailability('Song.flac'), 'unknown')
})
