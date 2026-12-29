import type { JsonDocumentStore, MediaFileSystem } from './ports'

const buildName = (name: string, suffix: string) => `${name}${suffix}`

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

  async read<T>(name: string): Promise<T | null> {
    const value = await this.fs.readText(this.getPath(name)).catch(() => null)
    if (!value) return null
    try {
      return JSON.parse(value) as T
    } catch {
      return null
    }
  }

  async write(name: string, value: unknown): Promise<void> {
    const run = async() => {
      await this.fs.mkdirp(this.directory)
      const target = this.getPath(name)
      const temporary = `${target}.tmp-${Date.now()}-${Math.random().toString(36).slice(2)}`
      const backup = buildName(target, '.bak')
      await this.fs.writeText(temporary, JSON.stringify(value))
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
      if (hasTarget) await this.fs.unlink(backup).catch(() => {})
    }
    this.queue = this.queue.then(run, run)
    return this.queue.then(() => undefined)
  }

  async remove(name: string): Promise<void> {
    const target = this.getPath(name)
    await this.fs.unlink(target).catch(() => {})
    await this.fs.unlink(buildName(target, '.bak')).catch(() => {})
  }
}
