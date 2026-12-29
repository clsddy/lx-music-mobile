import { isSettingProfileFresh, markSettingProfileReady } from '@/config/setting'
import { storageDataPrefix } from '@/config/constant'
import { saveData } from '@/plugins/storage'
import settingActions from '@/store/setting/action'
import settingState from '@/store/setting/state'
import commonState from '@/store/common/state'
import commonActions from '@/store/common/action'
import themeActions from '@/store/theme/action'
import { getAllThemes, getTheme } from '@/theme/themes'
import { setLanguage as applyLanguage } from '@/lang/i18n'
import { getUserApiList, saveFontSize } from '@/utils/data'
import { createDocumentFolderBackend } from '@/utils/nativeModules/documentFolder'
import type { ExternalRootAccess } from '@/core/mediaLibrary/ports'
import {
  createSettingsSnapshot,
  parseSettingsSnapshot,
  SETTINGS_SNAPSHOT_PATH,
  SETTINGS_SNAPSHOT_MAX_BYTES,
  type ParsedSettingsSnapshot,
  type SettingsActiveSource,
  type SettingsSnapshotV1,
} from './settingsSnapshot'

export interface ExternalSettingsSyncResult {
  restored: boolean
  activeSourceId: string | null
}

let snapshotWriteTimer: ReturnType<typeof setTimeout> | null = null
let snapshotWritePending: Promise<void> | null = null
let snapshotDirty = false

const getActiveSourceSnapshot = async(apiId: string): Promise<SettingsActiveSource | null> => {
  if (!apiId) return null
  if (!/^user_api/.test(apiId)) return { kind: 'builtin', id: apiId }
  const list = await getUserApiList()
  const target = list.find(api => api.id === apiId)
  if (!target) return null
  return {
    kind: 'user_api',
    name: target.name,
    ...(target.sourceHash ? { sourceHash: target.sourceHash } : {}),
  }
}

export const buildCurrentSettingsSnapshot = async(now = Date.now()): Promise<SettingsSnapshotV1> => {
  const activeSource = await getActiveSourceSnapshot(settingState.setting['common.apiSource'])
  return createSettingsSnapshot({
    setting: settingState.setting,
    fontSize: commonState.fontSize,
    activeSource,
    now,
  })
}

export const writeCurrentSettingsSnapshot = async(access: ExternalRootAccess) => {
  const snapshot = await buildCurrentSettingsSnapshot()
  const text = JSON.stringify(snapshot)
  const currentStat = await access.stat(SETTINGS_SNAPSHOT_PATH).catch(() => null)
  const current = currentStat?.isFile && currentStat.size <= SETTINGS_SNAPSHOT_MAX_BYTES
    ? await access.readText(SETTINGS_SNAPSHOT_PATH)
    : null
  if (current === text) return false
  await access.writeTextAtomic(SETTINGS_SNAPSHOT_PATH, text)
  return true
}

const resolveRestoredActiveSource = async(source: SettingsActiveSource | null) => {
  if (!source) return null
  if (source.kind === 'builtin') return source.id
  const list = await getUserApiList()
  const byHash = source.sourceHash ? list.find(api => api.sourceHash === source.sourceHash) : null
  if (byHash) return byHash.id
  const byName = source.name ? list.find(api => api.name === source.name) : null
  return byName?.id ?? null
}

const filterKnownThemePreferences = async(preferences: Partial<LX.AppSetting>) => {
  const keys = ['theme.id', 'theme.lightId', 'theme.darkId'] as const
  if (!keys.some(key => Object.prototype.hasOwnProperty.call(preferences, key))) return preferences
  const { themes, userThemes } = await getAllThemes()
  const validIds = new Set([...themes, ...userThemes].map(theme => theme.id))
  const filtered = { ...preferences }
  for (const key of keys) {
    const value = filtered[key]
    if (typeof value === 'string' && !validIds.has(value)) delete filtered[key]
  }
  return filtered
}

export const applySettingsSnapshot = async(snapshot: ParsedSettingsSnapshot) => {
  let preferences: Partial<LX.AppSetting> = { ...snapshot.preferences }
  let activeSourceId: string | null = null
  if (snapshot.activeSource) {
    activeSourceId = await resolveRestoredActiveSource(snapshot.activeSource)
    if (activeSourceId) preferences['common.apiSource'] = activeSourceId
    else delete preferences['common.apiSource']
  } else {
    delete preferences['common.apiSource']
  }

  preferences = await filterKnownThemePreferences(preferences)
  const previousSettings = { ...settingState.setting }
  const previousFontSize = commonState.fontSize
  const previousGlobalFontSize = global.lx.fontSize
  const previousLanguage = global.i18n?.locale ?? null
  const previousTheme = await getTheme()

  const attempt = async(task: () => unknown) => {
    try {
      await task()
    } catch {}
  }

  try {
    settingActions.updateSetting(preferences)
    await saveData(storageDataPrefix.setting, settingState.setting)
    await saveFontSize(snapshot.fontSize)
    const theme = await getTheme()

    global.lx.fontSize = snapshot.fontSize
    commonActions.setFontSize(snapshot.fontSize)
    const lang = settingState.setting['common.langId']
    if (lang && global.i18n != null && global.i18n.availableLocales.includes(lang)) {
      applyLanguage(lang)
    }
    themeActions.setTheme(theme)
    return activeSourceId
  } catch (error) {
    await attempt(() => { settingActions.updateSetting(previousSettings) })
    await attempt(async() => saveData(storageDataPrefix.setting, settingState.setting))
    await attempt(async() => saveFontSize(previousFontSize))
    await attempt(() => {
      global.lx.fontSize = previousGlobalFontSize
      commonActions.setFontSize(previousFontSize)
    })
    if (previousLanguage && global.i18n != null && global.i18n.availableLocales.includes(previousLanguage)) {
      await attempt(() => { applyLanguage(previousLanguage) })
    }
    await attempt(() => { themeActions.setTheme(previousTheme) })
    throw error
  }
}

export const syncExternalSettingsFromAccess = async(
  access: ExternalRootAccess,
): Promise<ExternalSettingsSyncResult> => {
  let restored = false
  let activeSourceId: string | null = null
  if (isSettingProfileFresh()) {
    const stat = await access.stat(SETTINGS_SNAPSHOT_PATH).catch(() => null)
    if (stat?.isFile && stat.size > 0 && stat.size <= SETTINGS_SNAPSHOT_MAX_BYTES) {
      const text = await access.readText(SETTINGS_SNAPSHOT_PATH)
      if (typeof text === 'string' && text.length > 0) {
        const parsed = parseSettingsSnapshot(text)
        if (parsed) {
          activeSourceId = await applySettingsSnapshot(parsed)
          restored = true
        }
      }
    }
    await markSettingProfileReady()
  }
  await writeCurrentSettingsSnapshot(access).catch(() => {})
  return { restored, activeSourceId }
}

export const flushSettingsSnapshotWrite = async() => {
  if (snapshotWriteTimer != null) {
    clearTimeout(snapshotWriteTimer)
    snapshotWriteTimer = null
  }
  if (!snapshotDirty || isSettingProfileFresh()) return
  if (snapshotWritePending != null) {
    await snapshotWritePending.catch(() => {})
    if (!snapshotDirty) return
  }
  snapshotDirty = false
  const task = (async() => {
    const backend = createDocumentFolderBackend()
    if (!backend) throw new Error('External folder is not supported')
    const access = await backend.beginAccess()
    try {
      await writeCurrentSettingsSnapshot(access)
    } finally {
      await access.release().catch(() => {})
    }
  })()
  // eslint-disable-next-line require-atomic-updates
  snapshotWritePending = task
  try {
    await task
  } catch {
    // eslint-disable-next-line require-atomic-updates
    snapshotDirty = true
  } finally {
    if (snapshotWritePending === task) snapshotWritePending = null
  }
}

export const scheduleSettingsSnapshotWrite = () => {
  snapshotDirty = true
  if (isSettingProfileFresh()) return
  if (snapshotWriteTimer != null) clearTimeout(snapshotWriteTimer)
  snapshotWriteTimer = setTimeout(() => {
    snapshotWriteTimer = null
    void flushSettingsSnapshotWrite()
  }, 800)
}
