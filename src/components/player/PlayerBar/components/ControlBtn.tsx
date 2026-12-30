import IconButton from '@/components/common/IconButton'
import { useIsPlay } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { playNext, playPrev, togglePlay } from '@/core/player/player'
import { useHorizontalMode } from '@/utils/hooks'
import { markTimeoutExitInteraction } from '@/core/player/timeoutExit'
import { useI18n } from '@/lang'

const BTN_SIZE = 24
const handlePlayPrev = () => {
  markTimeoutExitInteraction()
  void playPrev()
}
const handlePlayNext = () => {
  markTimeoutExitInteraction()
  void playNext()
}

const PlayPrevBtn = () => {
  const theme = useTheme()
  const t = useI18n()

  return (
    <IconButton
      name="prevMusic"
      label={t('play_prev')}
      color={theme['c-button-font']}
      size={BTN_SIZE}
      onPress={handlePlayPrev}
    />
  )
}

const PlayNextBtn = () => {
  const theme = useTheme()
  const t = useI18n()

  return (
    <IconButton
      name="nextMusic"
      label={t('play_next')}
      color={theme['c-button-font']}
      size={BTN_SIZE}
      onPress={handlePlayNext}
    />
  )
}

const TogglePlayBtn = () => {
  const isPlay = useIsPlay()
  const theme = useTheme()
  const t = useI18n()

  return (
    <IconButton
      name={isPlay ? 'pause' : 'play'}
      label={t(isPlay ? 'pause' : 'play')}
      color={theme['c-button-font']}
      size={BTN_SIZE}
      testID="player-bar-toggle"
      onPress={() => {
        markTimeoutExitInteraction()
        togglePlay()
      }}
    />
  )
}

export default () => {
  const isHorizontalMode = useHorizontalMode()
  return (
    <>
      { isHorizontalMode ? <PlayPrevBtn /> : null }
      <TogglePlayBtn />
      <PlayNextBtn />
    </>
  )
}
