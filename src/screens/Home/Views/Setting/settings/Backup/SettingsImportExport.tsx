import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Platform } from 'react-native'

import ChoosePath, { type ChoosePathType } from '@/components/common/ChoosePath'
import { handleExportSettings, handleImportSettings } from './settingsActions'

export interface SettingsImportExportType {
  import: () => void
  export: () => void
}

export default forwardRef<SettingsImportExportType, {}>((props, ref) => {
  const [visible, setVisible] = useState(false)
  const choosePathRef = useRef<ChoosePathType>(null)
  const actionRef = useRef<'import' | 'export'>('import')
  const pendingShowRef = useRef<'import' | 'export' | null>(null)

  useEffect(() => {
    if (!visible || !pendingShowRef.current || !choosePathRef.current) return
    const action = pendingShowRef.current
    pendingShowRef.current = null
    if (action === 'import') {
      choosePathRef.current.show({
        title: global.i18n.t('setting_backup_part_import_setting_desc'),
        dirOnly: false,
        filter: ['json'],
      })
    } else {
      choosePathRef.current.show({
        title: global.i18n.t('setting_backup_part_export_setting_desc'),
        dirOnly: true,
      })
    }
  }, [visible])

  useImperativeHandle(ref, () => ({
    import() {
      actionRef.current = 'import'
      if (visible) {
        choosePathRef.current?.show({
          title: global.i18n.t('setting_backup_part_import_setting_desc'),
          dirOnly: false,
          filter: ['json'],
        })
      } else {
        pendingShowRef.current = 'import'
        setVisible(true)
      }
    },
    export() {
      actionRef.current = 'export'
      if (Platform.OS === 'ios') {
        void handleExportSettings()
        return
      }
      if (visible) {
        choosePathRef.current?.show({
          title: global.i18n.t('setting_backup_part_export_setting_desc'),
          dirOnly: true,
        })
      } else {
        pendingShowRef.current = 'export'
        setVisible(true)
      }
    },
  }))

  return visible
    ? <ChoosePath ref={choosePathRef} onConfirm={path => {
      if (actionRef.current === 'import') void handleImportSettings(path)
      else void handleExportSettings(path)
    }} />
    : null
})
