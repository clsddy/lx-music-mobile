import defaultSetting from '@/config/defaultSetting'
import { migrateSetting } from '@/config/migrateSetting'

export const SETTINGS_SNAPSHOT_PATH = '.lxmusic/settings-v1.json'
export const SETTINGS_SNAPSHOT_SCHEMA_VERSION = 1
export const SETTINGS_SNAPSHOT_MAX_BYTES = 256 * 1024

const FONT_SIZES = [0.8, 0.9, 1, 1.1, 1.2, 1.3]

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
])

const ENUM_VALUES: Partial<Record<keyof LX.AppSetting, readonly unknown[]>> = {
  'common.sourceNameType': ['alias', 'real'],
  'common.shareType': ['system', 'clipboard'],
  'common.drawerLayoutPosition': ['left', 'right'],
  'player.togglePlayMethod': ['listLoop', 'random', 'list', 'singleLoop', 'none'],
  'list.addMusicLocationType': ['top', 'bottom'],
}

const NUMERIC_RANGES: Partial<Record<keyof LX.AppSetting, readonly [number, number]>> = {
  'player.volume': [0, 1],
  'player.playbackRate': [0.25, 4],
  'onlineCache.limitMiB': [0, 1024 * 1024],
}

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

const isExcludedKey = (key: string) => {
  return EXCLUDED_KEYS.has(key) || key.startsWith('sync.')
}

const sanitizeSettingValue = (key: keyof LX.AppSetting, value: unknown): unknown => {
  if (isExcludedKey(key)) return undefined
  const defaultValue = defaultSetting[key]
  if (defaultValue === null) return value === null || typeof value === 'string' ? value : undefined
  if (value === null) return undefined
  if (typeof value !== typeof defaultValue) return undefined
  if (typeof value === 'number' && !Number.isFinite(value)) return undefined
  const enumValues = ENUM_VALUES[key]
  if (enumValues && !enumValues.includes(value)) return undefined
  const range = NUMERIC_RANGES[key]
  if (range && (typeof value !== 'number' || value < range[0] || value > range[1])) return undefined
  return value
}

const sanitizeFontSize = (value: unknown) => {
  return typeof value === 'number' && FONT_SIZES.includes(value) ? value : 1
}

const sanitizeActiveSource = (value: unknown): SettingsActiveSource | null => {
  if (!isRecord(value)) return null
  if (value.kind === 'builtin') {
    return typeof value.id === 'string' && value.id.length > 0
      ? { kind: 'builtin', id: value.id }
      : null
  }
  if (value.kind === 'user_api') {
    const name = typeof value.name === 'string' && value.name.length > 0 ? value.name : undefined
    const sourceHash = typeof value.sourceHash === 'string' && value.sourceHash.length > 0 ? value.sourceHash : undefined
    if (name != null || sourceHash != null) return { kind: 'user_api', ...(name ? { name } : {}), ...(sourceHash ? { sourceHash } : {}) }
  }
  return null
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
  if (typeof text !== 'string' || !text.length || text.length > SETTINGS_SNAPSHOT_MAX_BYTES) return null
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
