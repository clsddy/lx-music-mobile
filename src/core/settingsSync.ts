import { isSettingProfileFresh, markSettingProfileReady } from '@/config/setting'
import { storageDataPrefix } from '@/config/constant'
import { saveData } from '@/plugins/storage'
import settingActions from '@/store/setting/action'
import settingState from '@/store/setting/state'
import commonState from '@/store/common/state'
import commonActions from '@/store/common/action'
import themeActions from '@/store/theme/action'
import { getAllThemes, getThemeForSetting } from '@/theme/themes'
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

let settingsTaskQueue: Promise<void> = Promise.resolve()
let snapshotWriteTimer: ReturnType<typeof setTimeout> | null = null
let snapshotDirty = false

const runSettingsTask = async<T>(task: () => Promise<T> | T): Promise<T> => {
  const result = settingsTaskQueue.then(task, task)
  settingsTaskQueue = result.then(() => undefined, () => undefined)
  return result
}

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

const buildCurrentSettingsSnapshotRaw = async(now = Date.now()): Promise<SettingsSnapshotV1> => {
  const activeSource = await getActiveSourceSnapshot(settingState.setting['common.apiSource'])
  return createSettingsSnapshot({
    setting: settingState.setting,
    fontSize: commonState.fontSize,
    activeSource,
    now,
  })
}

export const buildCurrentSettingsSnapshot = async(now = Date.now()): Promise<SettingsSnapshotV1> => {
  return await runSettingsTask(async() => await buildCurrentSettingsSnapshotRaw(now))
}

const writeCurrentSettingsSnapshotRaw = async(access: ExternalRootAccess) => {
  const snapshot = await buildCurrentSettingsSnapshotRaw()
  const text = JSON.stringify(snapshot)
  const currentStat = await access.stat(SETTINGS_SNAPSHOT_PATH).catch(() => null)
  const current = currentStat?.isFile && currentStat.size <= SETTINGS_SNAPSHOT_MAX_BYTES
    ? await access.readText(SETTINGS_SNAPSHOT_PATH)
    : null
  if (current === text) return false
  await access.writeTextAtomic(SETTINGS_SNAPSHOT_PATH, text)
  return true
}

export const writeCurrentSettingsSnapshot = async(access: ExternalRootAccess) => {
  return await runSettingsTask(async() => await writeCurrentSettingsSnapshotRaw(access))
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

const settingsEqual = (left: LX.AppSetting, right: LX.AppSetting) => {
  const leftRecord = left as unknown as Record<string, unknown>
  const rightRecord = right as unknown as Record<string, unknown>
  const keys = new Set([...Object.keys(leftRecord), ...Object.keys(rightRecord)])
  for (const key of keys) {
    if (leftRecord[key] !== rightRecord[key]) return false
  }
  return true
}

const repairPersistedSettings = async() => {
  for (let attempt = 0; attempt < 5; attempt++) {
    const settings = { ...settingState.setting }
    const fontSize = commonState.fontSize
    let saved = true
    try {
      await saveData(storageDataPrefix.setting, settings)
    } catch {
      saved = false
    }
    try {
      await saveFontSize(fontSize)
    } catch {
      saved = false
    }
    if (saved && settingsEqual(settingState.setting, settings) && commonState.fontSize === fontSize) return
  }
}

type ResolvedTheme = Awaited<ReturnType<typeof getThemeForSetting>>

const stageSettingsSnapshot = async(
  preferences: Partial<LX.AppSetting>,
  fontSize: number,
): Promise<{
  baseSettings: LX.AppSetting
  baseFontSize: number
  previousTheme: ResolvedTheme
  nextTheme: ResolvedTheme
}> => {
  let wroteCandidate = false
  try {
    for (let attempt = 0; attempt < 5; attempt++) {
      const baseSettings = { ...settingState.setting }
      const baseFontSize = commonState.fontSize
      const candidateSettings = { ...baseSettings, ...preferences }
      const [previousTheme, nextTheme] = await Promise.all([
        getThemeForSetting(baseSettings),
        getThemeForSetting(candidateSettings),
      ])
      await saveData(storageDataPrefix.setting, candidateSettings)
      wroteCandidate = true
      await saveFontSize(fontSize)
      if (settingsEqual(settingState.setting, baseSettings) && commonState.fontSize === baseFontSize) {
        return { baseSettings, baseFontSize, previousTheme, nextTheme }
      }
    }
  } catch (error) {
    if (wroteCandidate) await repairPersistedSettings().catch(() => {})
    throw error
  }
  if (wroteCandidate) await repairPersistedSettings().catch(() => {})
  throw new Error('Settings changed during snapshot restore')
}

const applySettingsSnapshotRaw = async(snapshot: ParsedSettingsSnapshot) => {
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
  const staged = await stageSettingsSnapshot(preferences, snapshot.fontSize)

  const previousGlobalFontSize = global.lx.fontSize
  const previousLanguage = global.i18n?.locale ?? null
  const attemptSync = (task: () => unknown) => {
    try {
      task()
    } catch {}
  }

  try {
    settingActions.updateSetting(preferences)
    global.lx.fontSize = snapshot.fontSize
    commonActions.setFontSize(snapshot.fontSize)
    const lang = settingState.setting['common.langId']
    if (lang && global.i18n != null && global.i18n.availableLocales.includes(lang)) {
      applyLanguage(lang)
    }
    themeActions.setTheme(staged.nextTheme)
    return activeSourceId
  } catch (error) {
    attemptSync(() => { settingActions.updateSetting(staged.baseSettings) })
    attemptSync(() => {
      global.lx.fontSize = previousGlobalFontSize
      commonActions.setFontSize(staged.baseFontSize)
    })
    if (previousLanguage && global.i18n != null && global.i18n.availableLocales.includes(previousLanguage)) {
      attemptSync(() => { applyLanguage(previousLanguage) })
    }
    attemptSync(() => { themeActions.setTheme(staged.previousTheme) })
    await repairPersistedSettings().catch(() => {})
    throw error
  }
}

export const applySettingsSnapshot = async(snapshot: ParsedSettingsSnapshot) => {
  return await runSettingsTask(async() => await applySettingsSnapshotRaw(snapshot))
}

export const syncExternalSettingsFromAccess = async(
  access: ExternalRootAccess,
): Promise<ExternalSettingsSyncResult> => {
  return await runSettingsTask(async() => {
    let restored = false
    let activeSourceId: string | null = null
    if (isSettingProfileFresh()) {
      const stat = await access.stat(SETTINGS_SNAPSHOT_PATH).catch(() => null)
      if (stat?.isFile && stat.size > 0 && stat.size <= SETTINGS_SNAPSHOT_MAX_BYTES) {
        const text = await access.readText(SETTINGS_SNAPSHOT_PATH)
        if (typeof text === 'string' && text.length > 0) {
          const parsed = parseSettingsSnapshot(text)
          if (parsed) {
            activeSourceId = await applySettingsSnapshotRaw(parsed)
            restored = true
          }
        }
      }
      await markSettingProfileReady()
    }
    await writeCurrentSettingsSnapshotRaw(access).catch(() => {})
    return { restored, activeSourceId }
  })
}

const flushSettingsSnapshotWriteRaw = async() => {
  if (snapshotWriteTimer != null) {
    clearTimeout(snapshotWriteTimer)
    snapshotWriteTimer = null
  }
  if (!snapshotDirty || isSettingProfileFresh()) return
  snapshotDirty = false
  try {
    const backend = createDocumentFolderBackend()
    if (!backend) throw new Error('External folder is not supported')
    const access = await backend.beginAccess()
    try {
      await writeCurrentSettingsSnapshotRaw(access)
    } finally {
      await access.release().catch(() => {})
    }
  } catch {
    // eslint-disable-next-line require-atomic-updates
    snapshotDirty = true
  }
}

export const flushSettingsSnapshotWrite = async() => {
  await runSettingsTask(flushSettingsSnapshotWriteRaw)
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
