import { memo, useCallback, useState } from 'react'
import { View, StyleSheet } from 'react-native'

import SeekBar from '@/components/player/SeekBar'
import Status from './Status'
import { usePlayerMusicInfo, useProgress } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import Badge from '@/components/common/Badge'
import { COMPONENT_IDS } from '@/config/constant'
import { usePageVisible } from '@/store/common/hook'
import { useBufferProgress } from '@/plugins/player'
import { useSettingValue } from '@/store/setting/hook'

const FONT_SIZE = 13

const PlayTimeCurrent = ({ timeStr }: { timeStr: string }) => {
  const theme = useTheme()
  return <Text size={FONT_SIZE} color={theme['c-500']}>{timeStr}</Text>
}

const PlayTimeMax = memo(({ timeStr }: { timeStr: string }) => {
  const theme = useTheme()
  return <Text size={FONT_SIZE} color={theme['c-500']}>{timeStr}</Text>
})

export default ({ isHome }: { isHome: boolean }) => {
  const theme = useTheme()
  const [autoUpdate, setAutoUpdate] = useState(true)
  const playerMusicInfo = usePlayerMusicInfo()
  const { maxPlayTimeStr, nowPlayTimeStr, progress, maxPlayTime } = useProgress(autoUpdate)
  const buffered = useBufferProgress()
  const allowProgressBarSeek = useSettingValue('common.allowProgressBarSeek')

  usePageVisible([COMPONENT_IDS.home], useCallback((visible) => {
    if (isHome) setAutoUpdate(visible)
  }, [isHome]))

  return (
    <View style={styles.container}>
      <View style={styles.infoRow} pointerEvents="none">
        <View style={styles.status}>
          <Status autoUpdate={autoUpdate} />
        </View>
        <View style={styles.timeRow}>
          {playerMusicInfo.quality ? <Badge type="tertiary">{playerMusicInfo.quality}</Badge> : null}
          <PlayTimeCurrent timeStr={nowPlayTimeStr} />
          <Text size={FONT_SIZE} color={theme['c-500']}> / </Text>
          <PlayTimeMax timeStr={maxPlayTimeStr} />
        </View>
      </View>
      <SeekBar
        style={styles.seek}
        progress={progress}
        duration={maxPlayTime}
        buffered={buffered}
        seekable={allowProgressBarSeek}
        trackPosition="bottom"
        testID="player-bar-seek"
      />
    </View>
  )
}

const styles = createStyle({
  container: {
    height: 44,
    flexGrow: 1,
    flexShrink: 0,
  },
  infoRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    paddingTop: 2,
    paddingHorizontal: 3,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  status: {
    flexGrow: 1,
    flexShrink: 1,
    paddingRight: 5,
  },
  timeRow: {
    flexGrow: 0,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  seek: StyleSheet.absoluteFillObject,
})
