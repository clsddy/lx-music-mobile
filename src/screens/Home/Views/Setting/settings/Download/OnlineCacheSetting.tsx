import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'

import Button from '../../components/Button'
import InputItem from '../../components/InputItem'
import SubTitle from '../../components/SubTitle'
import Text from '@/components/common/Text'
import { updateSetting } from '@/core/common'
import { getOnlineCache, onMediaLibraryEvent, type OnlineCacheUsage } from '@/core/mediaLibrary'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { sizeFormate } from '@/utils'
import { confirmDialog, createStyle, toast } from '@/utils/tools'

const MAX_LIMIT_MIB = 1024 * 1024

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const limitMiB = useSettingValue('onlineCache.limitMiB')
  const [usage, setUsage] = useState<OnlineCacheUsage>({
    usedBytes: 0,
    reservedBytes: 0,
    limitBytes: 0,
    entryCount: 0,
    availableBytes: null,
    lowSpace: false,
  })
  const [cleaning, setCleaning] = useState(false)

  const refreshUsage = useCallback(async() => {
    const cache = await getOnlineCache()
    setUsage(await cache.getUsage())
  }, [])

  useEffect(() => {
    void refreshUsage()
    return onMediaLibraryEvent((event) => {
      if (event.type === 'cache-changed') void refreshUsage()
    })
  }, [refreshUsage])

  const value = useMemo(() => String(Math.max(0, Math.floor(Number(limitMiB) || 0))), [limitMiB])
  const setLimit = useCallback((text: string, callback: (value: string) => void) => {
    let next = Math.floor(Number.parseInt(text, 10))
    if (!Number.isFinite(next) || next < 0) next = 0
    if (next > MAX_LIMIT_MIB) next = MAX_LIMIT_MIB
    callback(String(next))
    updateSetting({ 'onlineCache.limitMiB': next })
    void getOnlineCache().then(async cache => cache.enforceLimit()).then(refreshUsage).catch(() => {})
  }, [refreshUsage])

  const handleClear = useCallback(() => {
    if (cleaning) return
    void confirmDialog({
      message: t('setting_online_cache_clear_tip'),
      confirmButtonText: t('setting_online_cache_clear'),
    }).then(async(confirmed) => {
      if (!confirmed) return
      setCleaning(true)
      try {
        const cache = await getOnlineCache()
        await cache.clear()
        await refreshUsage()
        toast(t('setting_online_cache_clear_success'))
      } finally {
        setCleaning(false)
      }
    })
  }, [cleaning, refreshUsage, t])

  const limitEnabled = Number(limitMiB) > 0
  const limitBytes = Math.max(0, Number(limitMiB) || 0) * 1024 * 1024

  return (
    <SubTitle title={t('setting_online_cache')}>
      <InputItem
        value={value}
        label={t('setting_online_cache_limit')}
        onChanged={setLimit}
        keyboardType="number-pad"
        placeholder="0"
      />
      <Text size={12} color={theme['c-font-label']} style={styles.usage}>
        {limitEnabled
          ? t('setting_online_cache_usage', { used: sizeFormate(usage.usedBytes), limit: sizeFormate(limitBytes) })
          : t('setting_online_cache_disabled')}
      </Text>
      <Text size={11} color={theme['c-font-label']} style={styles.note}>{t('setting_online_cache_clear_tip')}</Text>
      {usage.lowSpace ? <Text size={11} color={theme['c-font-label']} style={styles.note}>{t('setting_online_cache_low_space')}</Text> : null}
      <View style={styles.actions}>
        <Button disabled={cleaning || usage.usedBytes <= 0} onPress={handleClear}>{t('setting_online_cache_clear')}</Button>
      </View>
    </SubTitle>
  )
})

const styles = createStyle({
  usage: {
    paddingLeft: 25,
    marginTop: -8,
    marginBottom: 5,
  },
  note: {
    paddingLeft: 25,
    paddingRight: 15,
    marginBottom: 8,
    lineHeight: 16,
  },
  actions: {
    paddingLeft: 25,
    flexDirection: 'row',
  },
})
