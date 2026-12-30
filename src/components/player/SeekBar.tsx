import { memo, useCallback, useEffect, useRef, useState } from 'react'
import {
  PanResponder,
  StyleSheet,
  View,
  type AccessibilityActionEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { useDrag } from '@/utils/hooks'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { markTimeoutExitInteraction } from '@/core/player/timeoutExit'
import { Touch } from '@/theme/tokens'

export interface SeekBarProps {
  progress: number
  duration: number
  buffered?: number
  seekable?: boolean
  trackPosition?: 'center' | 'bottom'
  height?: number
  style?: StyleProp<ViewStyle>
  testID?: string
}

const TRACK_HEIGHT = 4
const THUMB_SIZE = 12
const clamp01 = (value: number) => {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

export default memo(({
  progress,
  duration,
  buffered = 0,
  seekable = true,
  trackPosition = 'center',
  height = Touch.minTarget,
  style,
  testID,
}: SeekBarProps) => {
  const theme = useTheme()
  const t = useI18n()
  const [draging, setDraging] = useState(false)
  const [dragProgress, setDragProgress] = useState(0)
  const durationRef = useRef(duration)

  useEffect(() => {
    durationRef.current = duration
  }, [duration])

  const onSetProgress = useCallback((value: number) => {
    markTimeoutExitInteraction()
    global.app_event.setProgress(clamp01(value) * durationRef.current)
  }, [])

  const { onLayout, onDragStart, onDragEnd, onDrag } = useDrag(onSetProgress, setDraging, setDragProgress)

  const panResponder = useRef(PanResponder.create({
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponderCapture: () => true,
    onPanResponderMove: (evt, gestureState) => {
      onDrag(gestureState.dx)
    },
    onPanResponderGrant: (evt, gestureState) => {
      onDragStart(gestureState.dx, evt.nativeEvent.locationX)
    },
    onPanResponderRelease: () => { onDragEnd() },
    onPanResponderTerminate: () => { onDragEnd() },
  })).current

  const handleAccessibilityAction = useCallback((event: AccessibilityActionEvent) => {
    if (!seekable) return
    const actionName = event.nativeEvent.actionName
    if (actionName != 'increment' && actionName != 'decrement') return
    const nextProgress = clamp01(progress + (actionName == 'increment' ? 0.05 : -0.05))
    markTimeoutExitInteraction()
    global.app_event.setProgress(nextProgress * durationRef.current)
  }, [progress, seekable])

  const displayProgress = clamp01(draging ? dragProgress : progress)
  const progressStr: `${number}%` = `${displayProgress * 100}%`
  const bufferedStr: `${number}%` = `${clamp01(buffered) * 100}%`
  const playedColor = draging ? theme['c-primary-light-100-alpha-600'] : theme['c-primary']
  const thumbColor = draging ? theme['c-primary-light-100'] : theme['c-primary']

  return (
    <View
      style={[
        styles.container,
        { height },
        trackPosition == 'bottom' ? styles.bottomTrack : styles.centerTrack,
        style,
      ]}
      testID={testID}
    >
      <View style={styles.trackWrap}>
        <View style={[styles.bar, { backgroundColor: theme['c-primary-light-600-alpha-700'] }]} />
        <View style={[styles.bar, styles.fill, { width: bufferedStr, backgroundColor: theme['c-primary-light-300-alpha-600'] }]} />
        <View style={[styles.bar, styles.fill, { width: progressStr, backgroundColor: playedColor }]} />
        {seekable
          ? <View style={[styles.thumb, { left: progressStr, backgroundColor: thumbColor }]} />
          : null}
      </View>
      <View
        style={StyleSheet.absoluteFill}
        onLayout={onLayout}
        accessible
        accessibilityRole={seekable ? 'adjustable' : 'progressbar'}
        accessibilityLabel={t('player_seek')}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(displayProgress * 100) }}
        accessibilityActions={seekable
          ? [
              { name: 'increment', label: t('player_seek_forward') },
              { name: 'decrement', label: t('player_seek_backward') },
            ]
          : undefined}
        onAccessibilityAction={handleAccessibilityAction}
        {...(seekable ? panResponder.panHandlers : {})}
      />
    </View>
  )
})

const styles = StyleSheet.create({
  container: {
    width: '100%',
    justifyContent: 'center',
  },
  centerTrack: {
    justifyContent: 'center',
  },
  bottomTrack: {
    justifyContent: 'flex-end',
    paddingBottom: 6,
  },
  trackWrap: {
    height: TRACK_HEIGHT,
    width: '100%',
    position: 'relative',
  },
  bar: {
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
  },
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  thumb: {
    position: 'absolute',
    top: -(THUMB_SIZE - TRACK_HEIGHT) / 2,
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    marginLeft: -THUMB_SIZE / 2,
  },
})
