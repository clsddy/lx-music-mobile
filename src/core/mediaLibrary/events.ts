import type { ScanProgress } from './types'

export type MediaLibraryEvent =
  | { type: 'library-changed' }
  | { type: 'scan-progress', progress: ScanProgress }
  | { type: 'cache-changed' }

const listeners = new Set<(event: MediaLibraryEvent) => void>()

export const onMediaLibraryEvent = (listener: (event: MediaLibraryEvent) => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const emitMediaLibraryEvent = (event: MediaLibraryEvent) => {
  for (const listener of [...listeners]) {
    try {
      listener(event)
    } catch {}
  }
}
