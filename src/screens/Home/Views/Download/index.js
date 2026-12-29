import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { FlatList, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { confirmDialog, createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { Icon } from '@/components/common/Icon'
import { useNavActiveId } from '@/store/common/hook'
import { BorderWidths } from '@/theme'
import { sizeFormate } from '@/utils'
import { getDownloadTasks, removeDownloadTask } from '@/core/music/downloader'
import { getManualLibrary, onMediaLibraryEvent } from '@/core/mediaLibrary'
import { addTempPlayList } from '@/core/player/tempPlayList'
import { playNext } from '@/core/player/player'
import { LIST_IDS } from '@/config/constant'

const ProgressBar = memo(({ progress }) => {
  const theme = useTheme()
  return (
    <View style={[styles.progressTrack, { backgroundColor: theme['c-primary-light-800-alpha-500'] }]}>
      <View style={[styles.progressBar, { width: `${Math.max(0, Math.min(progress, 1)) * 100}%`, backgroundColor: theme['c-primary'] }]} />
    </View>
  )
})

const IconAction = memo(({ name, onPress, onLongPress, danger = false }) => {
  const theme = useTheme()
  return (
    <TouchableOpacity
      style={[styles.iconBtn, { backgroundColor: danger ? theme['c-primary-background-hover'] : theme['c-button-background'] }]}
      onPress={onPress}
      onLongPress={onLongPress}
      activeOpacity={0.75}
    >
      <Icon name={name} size={14} color={danger ? theme['c-font'] : theme['c-button-font']} />
    </TouchableOpacity>
  )
})

const DownloadRow = memo(({ item, onPlay, onRemoveRecord, onRemoveFile }) => {
  const theme = useTheme()
  const sizeText = useMemo(() => {
    if (item.total > 0) return `${sizeFormate(item.downloaded || 0)} / ${sizeFormate(item.total)}`
    if (item.size != null) return sizeFormate(item.size || 0)
    return ''
  }, [item.downloaded, item.size, item.total])
  const isRunning = item.status === 'run' || item.status === 'waiting'
  const isCompleted = item.status === 'completed'
  const location = item.locationKey ? global.i18n.t(item.locationKey) : ''
  const subtitle = [item.quality, location, item.statusText || item.status, sizeText].filter(Boolean).join(' · ')

  return (
    <View style={[
      styles.row,
      {
        borderColor: theme['c-border-background'],
        backgroundColor: isCompleted ? theme['c-primary-light-800-alpha-500'] : 'rgba(0,0,0,0.03)',
      },
    ]}>
      <Icon name="music" size={16} color={isCompleted ? theme['c-primary-font-active'] : theme['c-primary-font']} />
      <View style={styles.rowCenter}>
        <Text numberOfLines={1}>{item.name}</Text>
        <Text size={11} color={theme['c-font-label']} numberOfLines={1}>{subtitle}</Text>
        {isRunning ? <ProgressBar progress={item.progress || 0} /> : null}
      </View>
      <View style={styles.rowActions}>
        {isCompleted ? <IconAction name="play-outline" onPress={() => { onPlay(item).catch(() => {}) }} /> : null}
        {item.removable
          ? <IconAction
              name="remove"
              danger
              onPress={() => { onRemoveRecord(item).catch(() => {}) }}
              onLongPress={() => { onRemoveFile(item).catch(() => {}) }}
            />
          : null}
      </View>
    </View>
  )
})

export default () => {
  const t = (key, options) => global.i18n.t(key, options)
  const theme = useTheme()
  const navActiveId = useNavActiveId()
  const [isLoading, setLoading] = useState(false)
  const [entries, setEntries] = useState([])
  const [tasks, setTasks] = useState([])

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

  const handlePlay = async(item) => {
    if (!item.manualEntryId) return
    const manual = await getManualLibrary()
    const entry = manual.getEntryById(item.manualEntryId)
    const lease = await manual.acquireEntryLease(item.manualEntryId)
    if (!entry || !lease) {
      lease?.release()
      toast(t('setting_download_external_unavailable'), 'long')
      return
    }
    try {
      const path = lease.filePath
      const musicInfo = {
        id: path,
        name: entry.name,
        singer: entry.singer,
        source: 'local',
        interval: null,
        meta: {
          albumName: entry.albumName,
          filePath: path,
          songId: path,
          picUrl: '',
          ext: entry.ext,
          manualEntryId: entry.id,
        },
      }
      addTempPlayList([{ listId: LIST_IDS.PLAY_LATER, musicInfo, isTop: true }])
      await playNext().catch(() => {})
    } finally {
      lease.release()
    }
  }

  const handleRemoveRecord = async(item) => {
    if (item.taskId) {
      if (!await confirmDialog({
        title: '删除下载记录',
        message: `确定删除 ${item.name} 的下载记录吗？\n长按删除按钮可直接删除文件。`,
      })) return
      await removeDownloadTask(item.taskId, false)
    } else {
      await handleRemoveFile(item)
      return
    }
    await refresh(false)
  }

  const handleRemoveFile = async(item) => {
    if (!item.removable) return
    if (!await confirmDialog({
      title: '删除下载文件',
      message: `确定删除 ${item.name} 吗？`,
    })) return
    if (item.taskId) {
      await removeDownloadTask(item.taskId, true)
    } else if (item.manualEntryId) {
      try {
        const manual = await getManualLibrary()
        await manual.removeEntry(item.manualEntryId)
      } catch (err) {
        toast(err?.message || t('download_failed'), 'long')
        return
      }
    }
    await refresh(false)
  }

  return (
    <View style={styles.container}>
      <View style={[
        styles.header,
        { borderBottomColor: theme['c-border-background'] },
      ]}>
        <Text style={styles.title} size={17}>{t('nav_download')}</Text>
        <TouchableOpacity style={styles.refreshBtn} onPress={handleRefreshPress} activeOpacity={0.75}>
          <Text size={12}>{t('download_refresh')}</Text>
        </TouchableOpacity>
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
                renderItem={({ item }) => (
                  <DownloadRow
                    item={item}
                    onPlay={handlePlay}
                    onRemoveRecord={handleRemoveRecord}
                    onRemoveFile={handleRemoveFile}
                  />
                )}
              />
              )
            : <Text style={styles.tip} color={theme['c-font-label']}>{t('download_empty')}</Text>
      }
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
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 10,
    paddingHorizontal: 14,
  },
  title: {
    fontWeight: '700',
  },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
  },
  list: {
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  row: {
    borderWidth: BorderWidths.normal,
    borderRadius: 12,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowCenter: {
    flex: 1,
    paddingLeft: 8,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 8,
  },
  iconBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
  },
  progressTrack: {
    height: 4,
    borderRadius: 4,
    overflow: 'hidden',
    marginTop: 8,
  },
  progressBar: {
    height: '100%',
    borderRadius: 4,
  },
  tip: {
    textAlign: 'center',
    paddingVertical: 24,
  },
})
