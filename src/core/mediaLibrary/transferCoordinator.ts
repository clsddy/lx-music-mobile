export type CanonicalTransferKind = 'remote' | 'manual'

export interface CanonicalTransferLease {
  key: string
  kind: CanonicalTransferKind
  release: () => void
}

interface ActiveTransfer {
  kind: CanonicalTransferKind
  holders: number
}

export class CanonicalTransferCoordinator {
  private readonly active = new Map<string, ActiveTransfer>()
  private readonly manualWaiters = new Map<string, Array<(lease: CanonicalTransferLease) => void>>()
  private readonly changeWaiters = new Map<string, Set<() => void>>()

  private notify(key: string) {
    const waiters = this.changeWaiters.get(key)
    if (!waiters) return
    this.changeWaiters.delete(key)
    for (const resolve of waiters) resolve()
  }

  private createLease(key: string, kind: CanonicalTransferKind): CanonicalTransferLease {
    let released = false
    return {
      key,
      kind,
      release: () => {
        if (released) return
        released = true
        const current = this.active.get(key)
        if (!current || current.kind !== kind) return
        current.holders--
        if (current.holders > 0) return
        this.active.delete(key)
        this.notify(key)
        this.dispatchManual(key)
      },
    }
  }

  private dispatchManual(key: string) {
    if (this.active.has(key)) return
    const waiters = this.manualWaiters.get(key)
    const resolve = waiters?.shift()
    if (!waiters?.length) this.manualWaiters.delete(key)
    if (!resolve) return
    this.active.set(key, { kind: 'manual', holders: 1 })
    resolve(this.createLease(key, 'manual'))
    this.notify(key)
  }

  tryAcquireRemote(key: string): CanonicalTransferLease | null {
    const current = this.active.get(key)
    if (current?.kind === 'remote') {
      current.holders++
      return this.createLease(key, 'remote')
    }
    if (current?.kind === 'manual' || (this.manualWaiters.get(key)?.length ?? 0) > 0) return null
    this.active.set(key, { kind: 'remote', holders: 1 })
    this.notify(key)
    return this.createLease(key, 'remote')
  }

  async acquireManual(key: string): Promise<CanonicalTransferLease> {
    return await new Promise((resolve) => {
      let waiters = this.manualWaiters.get(key)
      if (!waiters) {
        waiters = []
        this.manualWaiters.set(key, waiters)
      }
      waiters.push(resolve)
      this.notify(key)
      this.dispatchManual(key)
    })
  }

  hasManualPending(key: string) {
    return this.active.get(key)?.kind === 'manual' || (this.manualWaiters.get(key)?.length ?? 0) > 0
  }

  hasActiveManual(key: string) {
    return this.active.get(key)?.kind === 'manual'
  }

  hasActiveRemote(key: string) {
    return this.active.get(key)?.kind === 'remote'
  }

  async waitForChange(key: string): Promise<void> {
    await new Promise<void>((resolve) => {
      let waiters = this.changeWaiters.get(key)
      if (!waiters) {
        waiters = new Set()
        this.changeWaiters.set(key, waiters)
      }
      waiters.add(resolve)
    })
  }

  async waitForManualIdle(key: string) {
    while (this.hasManualPending(key)) await this.waitForChange(key)
  }
}

const runnerCoordinator = new CanonicalTransferCoordinator()

export const getCanonicalTransferCoordinator = () => runnerCoordinator
