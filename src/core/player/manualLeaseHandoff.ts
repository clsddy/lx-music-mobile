import type { ResolvedMedia } from '@/core/mediaLibrary/types'

const DEFAULT_HANDOFF_TIMEOUT_MS = 60_000

interface PendingManualLease {
  lease: ResolvedMedia
  timer: ReturnType<typeof setTimeout>
}

const pendingLeases = new WeakMap<object, PendingManualLease>()

const cancelEntry = (musicInfo: object) => {
  const pending = pendingLeases.get(musicInfo)
  if (!pending) return null
  clearTimeout(pending.timer)
  pendingLeases.delete(musicInfo)
  return pending.lease
}

export const attachPendingManualLease = (
  musicInfo: object,
  lease: ResolvedMedia,
  timeoutMs = DEFAULT_HANDOFF_TIMEOUT_MS,
) => {
  cancelEntry(musicInfo)?.release()
  const pending: PendingManualLease = {
    lease,
    timer: setTimeout(() => {
      if (pendingLeases.get(musicInfo) !== pending) return
      pendingLeases.delete(musicInfo)
      lease.release()
    }, timeoutMs),
  }
  pendingLeases.set(musicInfo, pending)
}

export const takePendingManualLease = (musicInfo: object): ResolvedMedia | null => {
  return cancelEntry(musicInfo)
}

export const cancelPendingManualLease = (musicInfo: object) => {
  cancelEntry(musicInfo)?.release()
}
