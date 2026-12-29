import type { JsonDocumentStore, MediaFileSystem } from './ports'

const buildName = (name: string, suffix: string) => `${name}${suffix}`

interface ParsedDocument<T> {
  value: T
  valid: true
}

export class FileJsonDocumentStore implements JsonDocumentStore {
  private readonly directory: string
  private readonly fs: MediaFileSystem
  private queue: Promise<unknown> = Promise.resolve()

  constructor(fs: MediaFileSystem, directory: string) {
    this.fs = fs
    this.directory = directory
  }

  private getPath(name: string) {
    return `${this.directory}/${name}`.replace(/\/+/g, '/')
  }

  private async enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.queue.then(operation, operation)
    this.queue = run.then(() => undefined, () => undefined)
    return await run
  }

  private parse<T>(value: string | null): ParsedDocument<T> | null {
    if (value == null) return null
    try {
      return { value: JSON.parse(value) as T, valid: true }
    } catch {
      return null
    }
  }

  private async temporaryPaths(target: string) {
    const directory = target.slice(0, target.lastIndexOf('/')) || '/'
    const prefix = `${target.slice(target.lastIndexOf('/') + 1)}.tmp-`
    const items = await this.fs.readDir(directory).catch(() => [])
    return items
      .filter(item => item.isFile && item.name.startsWith(prefix))
      .sort((left, right) => right.name.localeCompare(left.name))
      .map(item => item.path)
  }

  private async cleanupTemporary(paths: string[], keep?: string) {
    for (const path of paths) {
      if (path === keep) continue
      await this.fs.unlink(path).catch(() => {})
    }
  }

  private async recover<T>(name: string): Promise<T | null> {
    const target = this.getPath(name)
    const backup = buildName(target, '.bak')
    const temporaryPaths = await this.temporaryPaths(target)
    const targetText = await this.fs.readText(target)
    const targetDocument = this.parse<T>(targetText)
    if (targetDocument) {
      await this.cleanupTemporary(temporaryPaths)
      await this.fs.unlink(backup).catch(() => {})
      return targetDocument.value
    }

    let recoveredTemporary: { path: string, document: ParsedDocument<T> } | null = null
    for (const path of temporaryPaths) {
      const document = this.parse<T>(await this.fs.readText(path).catch(() => null))
      if (!document) continue
      recoveredTemporary = { path, document }
      break
    }
    if (recoveredTemporary) {
      if (await this.fs.exists(target).catch(() => false)) await this.fs.unlink(target).catch(() => {})
      await this.fs.move(recoveredTemporary.path, target)
      await this.cleanupTemporary(temporaryPaths, recoveredTemporary.path)
      await this.fs.unlink(backup).catch(() => {})
      return recoveredTemporary.document.value
    }

    const backupText = await this.fs.readText(backup)
    const backupDocument = this.parse<T>(backupText)
    if (backupDocument) {
      if (await this.fs.exists(target).catch(() => false)) await this.fs.unlink(target).catch(() => {})
      await this.fs.move(backup, target)
      await this.cleanupTemporary(temporaryPaths)
      return backupDocument.value
    }

    if (targetText != null || backupText != null || temporaryPaths.length) {
      throw new Error(`Unable to recover corrupted JSON document: ${name}`)
    }
    return null
  }

  async read<T>(name: string): Promise<T | null> {
    return this.enqueue(async() => await this.recover<T>(name))
  }

  async write(name: string, value: unknown): Promise<void> {
    const serialized = JSON.stringify(value)
    return this.enqueue(async() => {
      await this.fs.mkdirp(this.directory)
      const target = this.getPath(name)
      const temporary = `${target}.tmp-${Date.now()}-${Math.random().toString(36).slice(2)}`
      const backup = buildName(target, '.bak')
      await this.fs.writeText(temporary, serialized)
      const hasTarget = await this.fs.exists(target)
      if (hasTarget) {
        if (await this.fs.exists(backup)) await this.fs.unlink(backup)
        await this.fs.move(target, backup)
      }
      try {
        await this.fs.move(temporary, target)
      } catch (error) {
        if (hasTarget && await this.fs.exists(backup)) {
          await this.fs.move(backup, target).catch(() => {})
        }
        await this.fs.unlink(temporary).catch(() => {})
        throw error
      }
      await this.fs.unlink(backup).catch(() => {})
      await this.cleanupTemporary(await this.temporaryPaths(target), temporary)
    })
  }

  async remove(name: string): Promise<void> {
    return this.enqueue(async() => {
      const target = this.getPath(name)
      await this.cleanupTemporary(await this.temporaryPaths(target))
      await this.fs.unlink(target).catch(() => {})
      await this.fs.unlink(buildName(target, '.bak')).catch(() => {})
    })
  }
}
