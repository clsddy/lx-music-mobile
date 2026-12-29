import { memo, useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'

import Button from '../../components/Button'
import SubTitle from '../../components/SubTitle'
import Text from '@/components/common/Text'
import { getManualLibrary, onMediaLibraryEvent, type ExternalRootStatus, type ScanProgress } from '@/core/mediaLibrary'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const [status, setStatus] = useState<ExternalRootStatus | null>(null)
  const [progress, setProgress] = useState<ScanProgress | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async() => {
    const manual = await getManualLibrary()
    setStatus(manual.getExternalStatus())
    setProgress(manual.getScanProgress())
  }, [])

  useEffect(() => {
    void refresh()
    return onMediaLibraryEvent((event) => {
      if (event.type === 'scan-progress') setProgress(event.progress)
      else if (event.type === 'library-changed') void refresh()
    })
  }, [refresh])

  const handleChoose = async() => {
    if (busy) return
    setBusy(true)
    try {
      const manual = await getManualLibrary()
      await manual.chooseExternalRoot()
      await refresh()
    } catch {} finally {
      setBusy(false)
    }
  }

  const handleRescan = async() => {
    if (busy) return
    setBusy(true)
    try {
      const manual = await getManualLibrary()
      await manual.refreshIndex(true)
      await refresh()
    } catch {} finally {
      setBusy(false)
    }
  }

  const statusText = status?.configured
    ? (status.available ? t('setting_download_external_ready', { name: status.displayName || status.pathHint }) : t('setting_download_external_unavailable'))
    : t('setting_download_external_missing')
  const scanning = progress && !progress.done

  return (
    <SubTitle title={t('setting_download_external_folder')}>
      <View style={styles.content}>
        <Text size={12} color={theme['c-font-label']} style={styles.status}>{statusText}</Text>
        {status?.pathHint ? <Text size={11} color={theme['c-font-label']} numberOfLines={2} style={styles.path}>{status.pathHint}</Text> : null}
        {scanning
          ? (
            <>
              <Text size={11} color={theme['c-font-label']} style={styles.progress}>
                {t('setting_download_external_scanning', {
                  scanned: progress.scanned,
                  matched: progress.matched,
                  skipped: progress.skipped,
                })}
              </Text>
              <View style={[styles.progressTrack, { backgroundColor: theme['c-primary-light-800-alpha-500'] }]}>
                <View
                  style={[
                    styles.progressBar,
                    {
                      width: `${Math.max(4, Math.min(100, progress.total > 0 ? progress.scanned / progress.total * 100 : 12))}%`,
                      backgroundColor: theme['c-primary'],
                    },
                  ]}
                />
              </View>
            </>
            )
          : null}
        <View style={styles.actions}>
          <Button disabled={busy} onPress={() => { void handleChoose() }}>{t('setting_download_external_choose')}</Button>
          <Button disabled={busy || !status?.configured} onPress={() => { void handleRescan() }}>{t('setting_download_external_rescan')}</Button>
        </View>
        <Text size={11} color={theme['c-font-label']} style={styles.note}>
          {t('setting_download_external_cross_uninstall')}
        </Text>
      </View>
    </SubTitle>
  )
})

const styles = createStyle({
  content: {
    paddingRight: 15,
  },
  status: {
    marginBottom: 4,
  },
  path: {
    marginBottom: 6,
  },
  progress: {
    marginBottom: 6,
  },
  progressTrack: {
    height: 4,
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 8,
  },
  progressBar: {
    height: '100%',
    borderRadius: 4,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 8,
  },
  note: {
    lineHeight: 16,
  },
})
