import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AccessibilityInfo, FlatList, View } from 'react-native'
import Text from '@/components/common/Text'
import Button from '@/components/common/Button'
import { Icon } from '@/components/common/Icon'
import IconButton from '@/components/common/IconButton'
import MoreButton from '@/components/common/MoreButton'
import Menu from '@/components/common/Menu'
import { confirmDialog, createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useNavActiveId } from '@/store/common/hook'
import { useI18n } from '@/lang'
import { BorderWidths } from '@/theme'
import { Radius, Space, Touch } from '@/theme/tokens'
import { sizeFormate } from '@/utils'
import { getDownloadTasks, removeDownloadTask } from '@/core/music/downloader'
import { getManualLibrary, onMediaLibraryEvent } from '@/core/mediaLibrary'
import { playManualEntry } from '@/core/player/manualEntry'

const ProgressBar = memo(({ progress }) => {
  const theme = useTheme()
  return (
    <View style={[styles.progressTrack, { backgroundColor: theme['c-primary-light-800-alpha-500'] }]}>
      <View style={[styles.progressBar, { width: `${Math.max(0, Math.min(progress, 1)) * 100}%`, backgroundColor: theme['c-primary'] }]} />
    </View>
  )
})

const DownloadRow = memo(({ item, error, onPlay, onShowMenu }) => {
  const theme = useTheme()
  const t = useI18n()
  const sizeText = useMemo(() => {
    if (item.total > 0) return `${sizeFormate(item.downloaded || 0)} / ${sizeFormate(item.total)}`
    if (item.size != null) return sizeFormate(item.size || 0)
    return ''
  }, [item.downloaded, item.size, item.total])
  const isRunning = item.status === 'run' || item.status === 'waiting'
  const isCompleted = item.status === 'completed'
  const location = item.locationKey ? t(item.locationKey) : ''
  const status = item.statusText || (item.status === 'completed' ? t('download_status_completed') : item.status)
  const subtitle = [item.quality, location, status, sizeText].filter(Boolean).join(' · ')

  return (
    <View style={[
      styles.row,
      {
        borderColor: theme['c-border-background'],
        backgroundColor: isCompleted ? theme['c-primary-light-800-alpha-500'] : theme['c-primary-alpha-900'],
      },
    ]}>
      <Icon name="music_time" size={16} color={isCompleted ? theme['c-primary-font-active'] : theme['c-primary-font']} />
      <View style={styles.rowCenter}>
        <Text numberOfLines={1}>{item.name}</Text>
        <Text variant="caption" color={theme['c-font-label']} numberOfLines={1}>{subtitle}</Text>
        {isRunning ? <ProgressBar progress={item.progress || 0} /> : null}
        {error
          ? <Text
              style={styles.rowError}
              variant="small"
              color={theme['c-primary-font-active']}
              numberOfLines={2}
              accessibilityLiveRegion="polite"
            >{error}</Text>
          : null}
      </View>
      <View style={styles.rowActions}>
        {isCompleted
          ? <IconButton
              name="play-outline"
              label={t('play')}
              variant="filled"
              testID={`download-play-${item.key}`}
              onPress={() => { onPlay(item) }}
            />
          : null}
        {item.removable
          ? <MoreButton
              label={t('more_actions')}
              variant="filled"
              testID={`download-more-${item.key}`}
              onShowMenu={position => { onShowMenu(item, position) }}
            />
          : null}
      </View>
    </View>
  )
})

export default () => {
  const t = useI18n()
  const theme = useTheme()
  const navActiveId = useNavActiveId()
  const [isLoading, setLoading] = useState(false)
  const [entries, setEntries] = useState([])
  const [tasks, setTasks] = useState([])
  const [rowErrors, setRowErrors] = useState({})
  const [menus, setMenus] = useState([])
  const menuRef = useRef(null)
  const menuItemRef = useRef(null)
  const rowErrorTimersRef = useRef({})

  const showRowError = useCallback((key, message) => {
    setRowErrors(prev => ({ ...prev, [key]: message }))
    AccessibilityInfo.announceForAccessibility?.(message)
    const timers = rowErrorTimersRef.current
    if (timers[key]) clearTimeout(timers[key])
    timers[key] = setTimeout(() => {
      delete timers[key]
      setRowErrors(prev => {
        if (!(key in prev)) return prev
        const next = { ...prev }
        delete next[key]
        return next
      })
    }, 5000)
  }, [])

  useEffect(() => () => {
    const timers = rowErrorTimersRef.current
    Object.keys(timers).forEach(key => { clearTimeout(timers[key]) })
  }, [])

  const refresh = useCallback(async(showLoading = false) => {
    if (showLoading) setLoading(true)
    try {
      const taskList = getDownloadTasks()
      const library = await getManualLibrary()
      const entryList = library.getEntries()
      setTasks(taskList)
      setEntries(entryList)
    } catch {
      setTasks(getDownloadTasks())
      setEntries([])
    } finally {
      if (showLoading) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (navActiveId == 'nav_download') {
      refresh(true).catch(() => {})
    }
  }, [navActiveId, refresh])

  useEffect(() => {
    const handleDownloadListUpdate = () => {
      if (navActiveId == 'nav_download') {
        refresh(false).catch(() => {})
      }
    }
    global.app_event.on('downloadListUpdate', handleDownloadListUpdate)
    const removeLibraryListener = onMediaLibraryEvent((event) => {
      if (event.type === 'library-changed' && navActiveId == 'nav_download') {
        refresh(false).catch(() => {})
      }
    })
    return () => {
      global.app_event.off('downloadListUpdate', handleDownloadListUpdate)
      removeLibraryListener()
    }
  }, [navActiveId, refresh])

  const mergedList = useMemo(() => {
    const entryById = new Map(entries.map(entry => [entry.id, entry]))
    const getLocationKey = (entry) => {
      if (!entry) return ''
      if (entry.layer === 'sandbox' && entry.status === 'fallback-pending-publish') return 'download_location_fallback'
      return entry.layer === 'external' ? 'download_location_external' : 'download_location_sandbox'
    }
    const taskItems = tasks.map(task => ({
      key: `task:${task.id}`,
      taskId: task.id,
      manualEntryId: task.manualEntryId,
      name: task.musicInfo.name,
      path: task.filePath,
      status: task.status,
      statusText: task.errorMessage || task.statusText,
      progress: task.progress,
      downloaded: task.downloaded,
      total: task.total,
      quality: task.quality,
      size: task.total || null,
      locationKey: getLocationKey(task.manualEntryId ? entryById.get(task.manualEntryId) : null),
      removable: !!task.filePath,
    }))
    const taskEntryIds = new Set(taskItems.map(item => item.manualEntryId).filter(Boolean))
    const fileItems = entries
      .filter(entry => !taskEntryIds.has(entry.id))
      .map(entry => ({
        key: `file:${entry.id}`,
        taskId: null,
        manualEntryId: entry.id,
        name: entry.name,
        path: entry.relativePath,
        status: 'completed',
        statusText: '',
        progress: 1,
        downloaded: entry.size,
        total: entry.size,
        quality: entry.actualQuality || '',
        size: entry.size,
        locationKey: getLocationKey(entry),
        removable: true,
      }))
    return [...taskItems, ...fileItems]
  }, [entries, tasks])

  const handleRefreshPress = () => {
    refresh(false)
      .then(() => {
        toast(t('download_refreshed'))
      })
      .catch(() => {})
  }

  const handlePlay = useCallback(async(item) => {
    if (!item.manualEntryId) return
    try {
      const result = await playManualEntry(item.manualEntryId)
      if (!result.ok) showRowError(item.key, t('setting_download_external_unavailable'))
    } catch {
      showRowError(item.key, t('download_failed'))
    }
  }, [showRowError, t])

  const handleRemoveRecord = useCallback(async(item) => {
    if (!item.taskId) return
    if (!await confirmDialog({
      title: t('download_remove_record_title'),
      message: t('download_remove_record_message', { name: item.name }),
    })) return
    try {
      await removeDownloadTask(item.taskId, false)
    } catch (err) {
      showRowError(item.key, err?.message || t('download_failed'))
      return
    }
    await refresh(false)
  }, [refresh, showRowError, t])

  const handleRemoveFile = useCallback(async(item) => {
    if (!item.removable) return
    if (!await confirmDialog({
      title: t('download_remove_file_title'),
      message: t('download_remove_file_message', { name: item.name }),
    })) return
    try {
      if (item.taskId) {
        await removeDownloadTask(item.taskId, true)
      } else if (item.manualEntryId) {
        const manual = await getManualLibrary()
        await manual.removeEntry(item.manualEntryId)
      }
    } catch (err) {
      const message = err?.message == 'The item is currently playing'
        ? t('download_currently_playing')
        : err?.message || t('download_failed')
      showRowError(item.key, message)
      return
    }
    await refresh(false)
  }, [refresh, showRowError, t])

  const handleShowMenu = useCallback((item, position) => {
    menuItemRef.current = item
    const menu = []
    if (item.taskId) menu.push({ action: 'removeRecord', label: t('download_remove_record') })
    if (item.removable) menu.push({ action: 'removeFile', label: t('download_remove_file') })
    setMenus(menu)
    menuRef.current?.show(position)
  }, [t])

  const handleMenuPress = useCallback(({ action }) => {
    const item = menuItemRef.current
    if (!item) return
    if (action == 'removeRecord') {
      handleRemoveRecord(item).catch(() => {})
    } else if (action == 'removeFile') {
      handleRemoveFile(item).catch(() => {})
    }
  }, [handleRemoveFile, handleRemoveRecord])

  return (
    <View style={styles.container}>
      <View style={[
        styles.header,
        { borderBottomColor: theme['c-border-background'] },
      ]}>
        <Button
          style={[styles.refreshBtn, { minHeight: Touch.minTarget }]}
          accessibilityRole="button"
          accessibilityLabel={t('download_refresh')}
          onPress={handleRefreshPress}
        >
          <Text variant="small">{t('download_refresh')}</Text>
        </Button>
      </View>
      {
        isLoading
          ? <Text style={styles.tip} color={theme['c-font-label']}>{t('download_loading')}</Text>
          : mergedList.length
            ? (
              <FlatList
                data={mergedList}
                contentContainerStyle={styles.list}
                keyExtractor={item => item.key}
                extraData={rowErrors}
                renderItem={({ item }) => (
                  <DownloadRow
                    item={item}
                    error={rowErrors[item.key]}
                    onPlay={handlePlay}
                    onShowMenu={handleShowMenu}
                  />
                )}
              />
              )
            : <Text style={styles.tip} color={theme['c-font-label']}>{t('download_empty')}</Text>
      }
      <Menu ref={menuRef} menus={menus} onPress={handleMenuPress} width={240} height={44} />
    </View>
  )
}

const styles = createStyle({
  container: {
    flex: 1,
  },
  header: {
    borderBottomWidth: BorderWidths.normal,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingTop: Space.xs,
    paddingBottom: Space.xs,
    paddingHorizontal: Space.md,
  },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.lg,
  },
  list: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.sm,
  },
  row: {
    borderWidth: BorderWidths.normal,
    borderRadius: Radius.lg,
    marginBottom: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowCenter: {
    flex: 1,
    paddingLeft: Space.xs,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: Space.xxs,
  },
  rowError: {
    marginTop: 2,
  },
  progressTrack: {
    height: 4,
    borderRadius: Radius.xs,
    overflow: 'hidden',
    marginTop: Space.xs,
  },
  progressBar: {
    height: '100%',
    borderRadius: Radius.xs,
  },
  tip: {
    textAlign: 'center',
    paddingVertical: Space.xl,
  },
})
