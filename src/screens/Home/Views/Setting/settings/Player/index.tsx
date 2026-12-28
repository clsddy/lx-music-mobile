import { memo } from 'react'

import Section from '../../components/Section'
import IsSavePlayTime from './IsSavePlayTime'
import PlayHighQuality from './PlayHighQuality'
import IsHandleAudioFocus from './IsHandleAudioFocus'
import IsEnableAudioOffload from './IsEnableAudioOffload'
import IsAutoCleanPlayedList from './IsAutoCleanPlayedList'
import IsShowBluetoothLyric from './IsShowBluetoothLyric'
import IsShowBluetoothFullLyric from './IsShowBluetoothFullLyric'
import IsShowCarwithLyric from './IsShowCarwithLyric'
import IsShowNotificationImage from './IsShowNotificationImage'
import IsShowLyricTranslation from './IsShowLyricTranslation'
import IsShowLyricRoma from './IsShowLyricRoma'
import IsS2T from './IsS2T'
import MaxCache from './MaxCache'
import { useI18n } from '@/lang'
import { Platform } from 'react-native'
import Download from '../Download'
import { isBluetoothLyricSupported } from '@/utils/nativeModules/lyricDesktop'


export default memo(() => {
  const t = useI18n()

  return (
    <Section title={t('setting_player')}>
      <IsSavePlayTime />
      <IsAutoCleanPlayedList />
      <IsHandleAudioFocus />
      <IsEnableAudioOffload />
      {isBluetoothLyricSupported ? (
        <>
          <IsShowBluetoothLyric />
          <IsShowBluetoothFullLyric />
        </>
      ) : null}
      {/* 车载歌词依赖 postinstall 给 react-native-track-player 打的 Android Java 补丁，iOS 原生没有对应字段 */}
      {Platform.OS === 'android' ? <IsShowCarwithLyric /> : null}
      <IsShowNotificationImage />
      <IsShowLyricTranslation />
      <IsShowLyricRoma />
      <IsS2T />
      <MaxCache />
      <PlayHighQuality />
      <Download />
    </Section>
  )
})
