import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

import SeekBar from '@/components/player/SeekBar'
import Status from './Status'
import { usePlayerMusicInfo, useProgress } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { useBufferProgress } from '@/plugins/player'
import Badge from '@/components/common/Badge'

const PlayTimeCurrent = ({ timeStr }: { timeStr: string }) => {
  const theme = useTheme()
  return <Text color={theme['c-500']}>{timeStr}</Text>
}

const PlayTimeMax = memo(({ timeStr }: { timeStr: string }) => {
  const theme = useTheme()
  return <Text color={theme['c-500']}>{timeStr}</Text>
})

export default () => {
  const theme = useTheme()
  const playerMusicInfo = usePlayerMusicInfo()
  const { maxPlayTimeStr, nowPlayTimeStr, progress, maxPlayTime } = useProgress()
  const buffered = useBufferProgress()

  return (
    <View style={styles.container}>
      <View style={styles.infoRow} pointerEvents="none">
        <View style={styles.status}>
          <Status />
        </View>
        <View style={styles.timeRow}>
          {playerMusicInfo.quality ? <Badge type="tertiary">{playerMusicInfo.quality}</Badge> : null}
          <PlayTimeCurrent timeStr={nowPlayTimeStr} />
          <Text color={theme['c-500']}> / </Text>
          <PlayTimeMax timeStr={maxPlayTimeStr} />
        </View>
      </View>
      <SeekBar
        style={styles.seek}
        progress={progress}
        duration={maxPlayTime}
        buffered={buffered}
        testID="play-detail-seek"
      />
    </View>
  )
}


const styles = createStyle({
  container: {
    marginVertical: 5,
    height: 44,
    paddingHorizontal: 5,
  },
  infoRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    paddingTop: 2,
    paddingHorizontal: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  timeRow: {
    flexGrow: 0,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  status: {
    flexGrow: 1,
    flexShrink: 1,
    paddingRight: 5,
  },
  seek: StyleSheet.absoluteFillObject,
})
