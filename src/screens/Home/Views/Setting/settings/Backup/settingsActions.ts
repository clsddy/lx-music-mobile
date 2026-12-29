import { Platform, Share } from 'react-native'

import { markSettingProfileReady } from '@/config/setting'
import { setApiSource } from '@/core/apiSource'
import {
  applySettingsSnapshot,
  buildCurrentSettingsSnapshot,
  scheduleSettingsSnapshotWrite,
} from '@/core/settingsSync'
import { parseSettingsSnapshot } from '@/core/settingsSnapshot'
import { readFile, temporaryDirectoryPath, unlink, writeFile } from '@/utils/fs'
import { toast } from '@/utils/tools'

export const handleExportSettings = async(path?: string) => {
  try {
    const snapshot = await buildCurrentSettingsSnapshot()
    const data = JSON.stringify(snapshot, null, 2)
    if (Platform.OS === 'ios') {
      const filePath = `${temporaryDirectoryPath}/lx_settings.json`
      await writeFile(filePath, data)
      try {
        await Share.share({
          title: 'LX Music 设置备份',
          url: `file://${filePath}`,
        }, {
          subject: 'LX Music 设置备份',
        })
      } finally {
        await unlink(filePath).catch(() => {})
      }
    } else {
      if (!path) throw new Error('No export path')
      await writeFile(`${path}/lx_settings.json`, data)
    }
    toast(global.i18n.t('setting_backup_part_export_setting_tip_success'))
  } catch (err: any) {
    toast(global.i18n.t('setting_backup_part_export_setting_tip_failed', { message: err.message as string }), 'long')
  }
}

export const handleImportSettings = async(path: string) => {
  try {
    const text = await readFile(path)
    if (!text) throw new Error('Read settings backup failed')
    const snapshot = parseSettingsSnapshot(text)
    if (!snapshot) throw new Error('Invalid settings backup')
    const activeSourceId = await applySettingsSnapshot(snapshot)
    await markSettingProfileReady()
    if (activeSourceId) setApiSource(activeSourceId)
    scheduleSettingsSnapshotWrite()
    toast(global.i18n.t('setting_backup_part_import_setting_tip_success'))
  } catch (err: any) {
    toast(global.i18n.t('setting_backup_part_import_setting_tip_failed', { message: err.message as string }), 'long')
  }
}
