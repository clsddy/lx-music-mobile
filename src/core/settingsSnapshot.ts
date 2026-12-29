import defaultSetting from '@/config/defaultSetting'
import { migrateSetting } from '@/config/migrateSetting'
import { isValidDownloadTemplate } from '@/utils/download'

export const SETTINGS_SNAPSHOT_PATH = '.lxmusic/settings-v1.json'
export const SETTINGS_SNAPSHOT_SCHEMA_VERSION = 1
export const SETTINGS_SNAPSHOT_MAX_BYTES = 256 * 1024

const FONT_SIZES = [0.8, 0.9, 1, 1.1, 1.2, 1.3]
const SUPPORTED_LOCALES = ['en_us', 'zh_cn', 'zh_tw'] as const
const BUILTIN_SOURCES = ['kw', 'kg', 'tx', 'wy', 'mg'] as const
const QUALITY_VALUES = [
  '128k',
  '192k',
  '320k',
  'flac',
  'flac24bit',
  'hires',
  'wav',
  'ape',
  'atmos',
  'atmos_plus',
  'master',
] as const
const SOUND_EFFECT_PRESETS = [
  'none',
  'pop',
  'dance',
  'rock',
  'classical',
  'vocal',
  'slow',
  'electronic',
  'subwoofer',
  'soft',
  'custom',
  'slowSong',
  'bass',
  'speech',
  'deep',
  'loudness',
] as const

interface NumericRule {
  min: number
  max: number
  step?: number
  integer?: boolean
}

export type SettingsActiveSource =
  | { kind: 'builtin', id: string }
  | { kind: 'user_api', name?: string, sourceHash?: string }

export interface SettingsSnapshotV1 {
  schemaVersion: 1
  settingVersion: string
  updatedAt: number
  preferences: Partial<LX.AppSetting>
  ui: {
    fontSize: number
  }
  activeSource: SettingsActiveSource | null
}

export interface ParsedSettingsSnapshot {
  settingVersion: string
  updatedAt: number
  preferences: Partial<LX.AppSetting>
  fontSize: number
  activeSource: SettingsActiveSource | null
}

const EXCLUDED_KEYS = new Set<string>([
  'version',
  'common.isAgreePact',
  'common.apiSource',
  'download.savePath',
  'player.timeoutExit',
  'player.timeoutExitCustomMinutes',
  'player.timeoutExitTimerType',
  'player.timeoutExitPlayed',
  'player.soundEffect.convolution.fileName',
  'desktopLyric.position.x',
  'desktopLyric.position.y',
])

const ENUM_VALUES: Record<string, readonly unknown[]> = {
  'common.langId': SUPPORTED_LOCALES,
  'common.sourceNameType': ['alias', 'real'],
  'common.shareType': ['system', 'clipboard'],
  'common.drawerLayoutPosition': ['left', 'right'],
  'player.togglePlayMethod': ['listLoop', 'random', 'list', 'singleLoop', 'none'],
  'player.playQuality': QUALITY_VALUES,
  'player.timeoutExitTimerType': ['preset', 'custom'],
  'player.soundEffect.preset': SOUND_EFFECT_PRESETS,
  'playDetail.style.align': ['left', 'center', 'right'],
  'desktopLyric.textPosition.x': ['left', 'center', 'right'],
  'desktopLyric.textPosition.y': ['top', 'center', 'bottom'],
  'list.addMusicLocationType': ['top', 'bottom'],
  'download.quality': QUALITY_VALUES,
}

const NUMERIC_RULES: Record<string, NumericRule> = {
  'player.volume': { min: 0, max: 1 },
  'player.playbackRate': { min: 0.25, max: 4 },
  'player.soundEffect.eq.31': { min: -15, max: 15, step: 0.1 },
  'player.soundEffect.eq.62': { min: -15, max: 15, step: 0.1 },
  'player.soundEffect.eq.125': { min: -15, max: 15, step: 0.1 },
  'player.soundEffect.eq.250': { min: -15, max: 15, step: 0.1 },
  'player.soundEffect.eq.500': { min: -15, max: 15, step: 0.1 },
  'player.soundEffect.eq.1000': { min: -15, max: 15, step: 0.1 },
  'player.soundEffect.eq.2000': { min: -15, max: 15, step: 0.1 },
  'player.soundEffect.eq.4000': { min: -15, max: 15, step: 0.1 },
  'player.soundEffect.eq.8000': { min: -15, max: 15, step: 0.1 },
  'player.soundEffect.eq.16000': { min: -15, max: 15, step: 0.1 },
  'player.soundEffect.convolution.mainGain': { min: 0, max: 50, step: 1 },
  'player.soundEffect.convolution.sendGain': { min: 0, max: 50, step: 1 },
  'player.soundEffect.panner.soundR': { min: 1, max: 30, step: 1 },
  'player.soundEffect.panner.speed': { min: 1, max: 50, step: 1 },
  'player.soundEffect.pitchShifter.playbackRate': { min: 0.5, max: 1.5, step: 0.01 },
  'playDetail.vertical.style.lrcFontSize': { min: 100, max: 300, step: 2 },
  'playDetail.horizontal.style.lrcFontSize': { min: 100, max: 300, step: 2 },
  'desktopLyric.width': { min: 10, max: 100, integer: true },
  'desktopLyric.maxLineNum': { min: 1, max: 8, integer: true },
  'desktopLyric.style.fontSize': { min: 100, max: 500, step: 2 },
  'desktopLyric.style.opacity': { min: 10, max: 100, step: 2 },
  'onlineCache.limitMiB': { min: 0, max: 1024 * 1024, integer: true },
}

const isValidColor = (value: string) => {
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) return true
  const match = /^rgba?\(([^)]+)\)$/i.exec(value.trim())
  if (!match) return false
  const parts = match[1].split(',').map(part => part.trim())
  if (parts.length !== 3 && parts.length !== 4) return false
  if (parts.slice(0, 3).some(part => !/^\d{1,3}$/.test(part))) return false
  if (parts.slice(0, 3).some(part => Number(part) > 255)) return false
  if (parts.length === 4 && (!/^(?:0|1|0?\.\d+)$/.test(parts[3]) || Number(parts[3]) > 1)) return false
  return true
}

const THEME_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/
const CACHE_SIZE_PATTERN = /^\d{1,10}$/

const STRING_VALIDATORS: Record<string, (value: string) => boolean> = {
  'player.cacheSize': value => {
    return value === '' || (CACHE_SIZE_PATTERN.test(value) && Number(value) <= 1024 * 1024 * 1024)
  },
  'download.fileName': isValidDownloadTemplate,
  'theme.id': value => THEME_ID_PATTERN.test(value),
  'theme.lightId': value => THEME_ID_PATTERN.test(value),
  'theme.darkId': value => THEME_ID_PATTERN.test(value),
  'desktopLyric.style.lyricUnplayColor': isValidColor,
  'desktopLyric.style.lyricPlayedColor': isValidColor,
  'desktopLyric.style.lyricShadowColor': isValidColor,
}

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

const isExcludedKey = (key: string) => {
  return EXCLUDED_KEYS.has(key) || key.startsWith('sync.')
}

const isValidNumber = (value: number, rule: NumericRule) => {
  if (!Number.isFinite(value) || value < rule.min || value > rule.max) return false
  if (rule.integer && !Number.isInteger(value)) return false
  if (rule.step) {
    const steps = (value - rule.min) / rule.step
    if (Math.abs(steps - Math.round(steps)) > 1e-7) return false
  }
  return true
}

const sanitizeSettingValue = (key: keyof LX.AppSetting, value: unknown): unknown => {
  if (isExcludedKey(key)) return undefined
  const defaultValue = defaultSetting[key]
  if (defaultValue === null) {
    if (value === null) return null
    return typeof value === 'string' && ENUM_VALUES[key]?.includes(value) ? value : undefined
  }
  if (value === null) return undefined
  if (typeof value !== typeof defaultValue) return undefined
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    const enumValues = ENUM_VALUES[key]
    if (enumValues) return enumValues.includes(value) ? value : undefined
    const validator = STRING_VALIDATORS[key]
    return validator?.(value) ? value : undefined
  }
  if (typeof value === 'number') {
    const rule = NUMERIC_RULES[key]
    return rule && isValidNumber(value, rule) ? value : undefined
  }
  return undefined
}

const sanitizeFontSize = (value: unknown) => {
  return typeof value === 'number' && FONT_SIZES.includes(value) ? value : 1
}

const sanitizeActiveSource = (value: unknown): SettingsActiveSource | null => {
  if (!isRecord(value)) return null
  if (value.kind === 'builtin') {
    return typeof value.id === 'string' && (BUILTIN_SOURCES as readonly string[]).includes(value.id)
      ? { kind: 'builtin', id: value.id }
      : null
  }
  if (value.kind === 'user_api') {
    const name = typeof value.name === 'string' && value.name.length > 0 && value.name.length <= 256 ? value.name : undefined
    const sourceHash = typeof value.sourceHash === 'string' && value.sourceHash.length > 0 && value.sourceHash.length <= 128 ? value.sourceHash : undefined
    if (name != null || sourceHash != null) return { kind: 'user_api', ...(name ? { name } : {}), ...(sourceHash ? { sourceHash } : {}) }
  }
  return null
}

const getUtf8ByteLength = (value: string) => {
  let bytes = 0
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff && index + 1 < value.length) {
      const next = value.charCodeAt(index + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4
        index++
      } else {
        bytes += 3
      }
    } else {
      bytes += 3
    }
  }
  return bytes
}

export const createSettingsSnapshot = ({
  setting,
  fontSize,
  activeSource,
  now = Date.now(),
}: {
  setting: LX.AppSetting
  fontSize: number
  activeSource: SettingsActiveSource | null
  now?: number
}): SettingsSnapshotV1 => {
  const preferences: Record<string, unknown> = {}
  for (const key of Object.keys(defaultSetting) as Array<keyof LX.AppSetting>) {
    const value = sanitizeSettingValue(key, setting[key])
    if (value !== undefined) preferences[key] = value
  }
  return {
    schemaVersion: SETTINGS_SNAPSHOT_SCHEMA_VERSION,
    settingVersion: typeof setting.version === 'string' ? setting.version : defaultSetting.version,
    updatedAt: now,
    preferences: preferences as Partial<LX.AppSetting>,
    ui: {
      fontSize: sanitizeFontSize(fontSize),
    },
    activeSource: sanitizeActiveSource(activeSource),
  }
}

export const parseSettingsSnapshot = (text: string): ParsedSettingsSnapshot | null => {
  if (typeof text !== 'string' || !text.length || getUtf8ByteLength(text) > SETTINGS_SNAPSHOT_MAX_BYTES) return null
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(raw) || raw.schemaVersion !== SETTINGS_SNAPSHOT_SCHEMA_VERSION) return null
  if (!isRecord(raw.preferences)) return null
  const settingVersion = typeof raw.settingVersion === 'string' && raw.settingVersion.length > 0
    ? raw.settingVersion
    : defaultSetting.version
  let sourcePreferences: Record<string, unknown> = { ...raw.preferences }
  if (settingVersion !== defaultSetting.version) {
    try {
      sourcePreferences = { ...migrateSetting({ ...sourcePreferences, version: settingVersion }) }
    } catch {}
  }
  const preferences: Record<string, unknown> = {}
  for (const key of Object.keys(defaultSetting) as Array<keyof LX.AppSetting>) {
    if (!Object.prototype.hasOwnProperty.call(sourcePreferences, key)) continue
    const value = sanitizeSettingValue(key, sourcePreferences[key])
    if (value !== undefined) preferences[key] = value
  }
  const ui = isRecord(raw.ui) ? raw.ui : {}
  return {
    settingVersion,
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
    preferences: preferences as Partial<LX.AppSetting>,
    fontSize: sanitizeFontSize(ui.fontSize),
    activeSource: sanitizeActiveSource(raw.activeSource),
  }
}
