import { memo, useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'

import CheckBoxItem from '../../components/CheckBoxItem'
import SubTitle from '../../components/SubTitle'
import Text from '@/components/common/Text'
import { updateSetting } from '@/core/common'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { sizeFormate } from '@/utils'
import { getManualLibrary, onMediaLibraryEvent } from '@/core/mediaLibrary'

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const keepCopy = useSettingValue('download.keepSandboxCopy')
  return (
    <SubTitle title={t('setting_download_storage_usage')}>
      <CheckBoxItem
        check={keepCopy}
        label={t('setting_download_external_keep_copy')}
        onChange={value => { updateSetting({ 'download.keepSandboxCopy': value }) }}
      />
      {keepCopy ? <Text size={11} color={theme['c-font-label']} style={styles.warning}>{t('setting_download_external_cross_uninstall')}</Text> : null}
      <DownloadUsage />
    </SubTitle>
  )
})

const DownloadUsage = memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const [usage, setUsage] = useState({ externalBytes: 0, sandboxBytes: 0, sandboxCopyBytes: 0, fallbackCount: 0 })

  const refresh = useCallback(async() => {
    const manual = await getManualLibrary()
    setUsage(manual.getUsage())
  }, [])

  useEffect(() => {
    void refresh()
    return onMediaLibraryEvent((event) => {
      if (event.type === 'library-changed') void refresh()
    })
  }, [refresh])

  return (
    <View style={styles.usage}>
      <Text size={12} color={theme['c-font-label']}>{t('setting_download_storage_external', { size: sizeFormate(usage.externalBytes) })}</Text>
      <Text size={12} color={theme['c-font-label']}>{t('setting_download_storage_sandbox', { size: sizeFormate(usage.sandboxBytes) })}</Text>
      {usage.sandboxCopyBytes > 0 ? <Text size={12} color={theme['c-font-label']}>{t('setting_download_storage_copy', { size: sizeFormate(usage.sandboxCopyBytes) })}</Text> : null}
      {usage.fallbackCount > 0 ? <Text size={12} color={theme['c-font-label']}>{t('setting_download_storage_fallback_count', { count: usage.fallbackCount })}</Text> : null}
    </View>
  )
})

const styles = createStyle({
  warning: {
    paddingLeft: 25,
    paddingRight: 15,
    marginTop: 4,
    lineHeight: 16,
  },
  usage: {
    paddingLeft: 25,
    marginTop: 8,
    gap: 3,
  },
})
