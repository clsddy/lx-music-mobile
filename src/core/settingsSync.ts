import { isSettingProfileFresh, markSettingProfileReady } from '@/config/setting'
import { storageDataPrefix } from '@/config/constant'
import { saveData } from '@/plugins/storage'
import settingActions from '@/store/setting/action'
import settingState from '@/store/setting/state'
import commonState from '@/store/common/state'
import commonActions from '@/store/common/action'
import themeActions from '@/store/theme/action'
import { getTheme } from '@/theme/themes'
import { setLanguage as applyLanguage } from '@/lang/i18n'
import { getUserApiList, saveFontSize } from '@/utils/data'
import { createDocumentFolderBackend } from '@/utils/nativeModules/documentFolder'
import type { ExternalRootAccess } from '@/core/mediaLibrary/ports'
import {
  createSettingsSnapshot,
  parseSettingsSnapshot,
  SETTINGS_SNAPSHOT_PATH,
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
  const current = await access.readText(SETTINGS_SNAPSHOT_PATH)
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

export const applySettingsSnapshot = async(snapshot: ParsedSettingsSnapshot) => {
  const preferences: Partial<LX.AppSetting> = { ...snapshot.preferences }
  let activeSourceId: string | null = null
  if (snapshot.activeSource) {
    activeSourceId = await resolveRestoredActiveSource(snapshot.activeSource)
    if (activeSourceId) preferences['common.apiSource'] = activeSourceId
    else delete preferences['common.apiSource']
  } else {
    delete preferences['common.apiSource']
  }

  settingActions.updateSetting(preferences)
  await saveData(storageDataPrefix.setting, settingState.setting)

  global.lx.fontSize = snapshot.fontSize
  commonActions.setFontSize(snapshot.fontSize)
  await saveFontSize(snapshot.fontSize)

  const lang = settingState.setting['common.langId']
  if (lang && global.i18n != null && global.i18n.availableLocales.includes(lang)) {
    applyLanguage(lang)
  }
  const theme = await getTheme()
  themeActions.setTheme(theme)
  return activeSourceId
}

export const syncExternalSettingsFromAccess = async(
  access: ExternalRootAccess,
): Promise<ExternalSettingsSyncResult> => {
  let restored = false
  let activeSourceId: string | null = null
  if (isSettingProfileFresh()) {
    const text = await access.readText(SETTINGS_SNAPSHOT_PATH)
    if (typeof text === 'string' && text.length > 0) {
      const parsed = parseSettingsSnapshot(text)
      if (parsed) {
        activeSourceId = await applySettingsSnapshot(parsed)
        restored = true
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
