import { sha256Hex } from '@/utils/sha256'
import type { ExternalRootAccess } from './ports'

export const SOURCE_ARCHIVE_SCAN_PAGE_SIZE = 100
export const SOURCE_ARCHIVE_MAX_BYTES = 9_000_000

export interface ArchivedSourceScript {
  fileName: string
  script: string
}

const sourceFilePattern = /\.js$/i

export const normalizeSourceScript = (script: string) => script.replace(/^\uFEFF/, '')

export const hasSourceScriptHeader = (script: string) => {
  return /^\/\*[\s\S]+?\*\//.test(normalizeSourceScript(script))
}

const safeSourceName = (name: string) => {
  const sanitized = Array.from(name.trim()).map((char) => {
    const codePoint = char.codePointAt(0) ?? 0
    if (codePoint <= 0x1f || codePoint === 0x7f || /[\\/:*?"<>|\s]/.test(char)) return '_'
    return char
  }).join('').replace(/^\.+/, '_').slice(0, 80)
  return sanitized || 'user_api'
}

export const getSourceArchiveFileName = (
  info: Pick<LX.UserApi.UserApiInfo, 'id' | 'name'>,
  script: string,
) => {
  const hash = sha256Hex(normalizeSourceScript(script)).slice(0, 12)
  return `lx-source-${safeSourceName(info.name || info.id)}-${hash}.js`
}

export const scanArchivedSourceScripts = async(access: ExternalRootAccess): Promise<ArchivedSourceScript[]> => {
  const scripts: ArchivedSourceScript[] = []
  let cursor: string | null = null
  do {
    const page = await access.scanPage(cursor, SOURCE_ARCHIVE_SCAN_PAGE_SIZE, true)
    cursor = page.nextCursor
    for (const item of page.items) {
      if (!item.isFile || item.name.startsWith('.') || !sourceFilePattern.test(item.name)) continue
      if (item.classification === 'placeholder') continue
      const stat = await access.stat(item.name).catch(() => null)
      if (!stat?.isFile || stat.classification === 'placeholder' || stat.size > SOURCE_ARCHIVE_MAX_BYTES) continue
      const text = await access.readText(item.name).catch(() => null)
      if (!text || text.length > SOURCE_ARCHIVE_MAX_BYTES || !hasSourceScriptHeader(text)) continue
      scripts.push({ fileName: item.name, script: normalizeSourceScript(text) })
    }
  } while (cursor)
  return scripts
}
