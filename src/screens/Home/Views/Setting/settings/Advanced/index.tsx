import { memo } from 'react'
import { Platform } from 'react-native'

import Section from '../../components/Section'
import SubTitle from '../../components/SubTitle'
import { useI18n } from '@/lang'

import IsStartupAutoPlay from '../Basic/IsStartupAutoPlay'
import IsStartupPushPlayDetailScreen from '../Basic/IsStartupPushPlayDetailScreen'
import IsShowBackBtn from '../Basic/IsShowBackBtn'
import IsShowExitBtn from '../Basic/IsShowExitBtn'
import IsAutoHidePlayBar from '../Basic/IsAutoHidePlayBar'
import IsHomePageScroll from '../Basic/IsHomePageScroll'
import IsAllowProgressBarSeek from '../Basic/IsAllowProgressBarSeek'
import IsUseSystemFileSelector from '../Basic/IsUseSystemFileSelector'
import IsAlwaysKeepStatusbarHeight from '../Basic/IsAlwaysKeepStatusbarHeight'
import DrawerLayoutPosition from '../Basic/DrawerLayoutPosition'
import ShareType from '../Basic/ShareType'

import IsEnableAudioOffload from '../Player/IsEnableAudioOffload'
import IsShowBluetoothLyric from '../Player/IsShowBluetoothLyric'
import IsShowBluetoothFullLyric from '../Player/IsShowBluetoothFullLyric'
import IsShowCarwithLyric from '../Player/IsShowCarwithLyric'
import IsShowNotificationImage from '../Player/IsShowNotificationImage'
import IsShowLyricTranslation from '../Player/IsShowLyricTranslation'
import IsShowLyricRoma from '../Player/IsShowLyricRoma'
import IsS2T from '../Player/IsS2T'
import MaxCache from '../Player/MaxCache'

import AdditionalOptions from '../Download/AdditionalOptions'

import IsShowHotSearch from '../Search/IsShowHotSearch'
import IsShowHistorySearch from '../Search/IsShowHistorySearch'
import IsClickPlayList from '../List/IsClickPlayList'
import IsShowAlbumName from '../List/IsShowAlbumName'
import IsShowInterval from '../List/IsShowInterval'
import AddMusicLocationType from '../List/AddMusicLocationType'
import { isBluetoothLyricSupported } from '@/utils/nativeModules/lyricDesktop'

export default memo(() => {
  const t = useI18n()

  return (
    <Section title={t('setting_advanced')}>
      <SubTitle title={t('setting_advanced_group_ui')}>
        <IsStartupAutoPlay />
        <IsStartupPushPlayDetailScreen />
        <IsShowBackBtn />
        <IsShowExitBtn />
        <IsAutoHidePlayBar />
        <IsHomePageScroll />
        <IsAllowProgressBarSeek />
        <IsUseSystemFileSelector />
        <IsAlwaysKeepStatusbarHeight />
      </SubTitle>
      <DrawerLayoutPosition />
      <ShareType />
      <SubTitle title={t('setting_advanced_group_player')}>
        <IsEnableAudioOffload />
        {isBluetoothLyricSupported ? (
          <>
            <IsShowBluetoothLyric />
            <IsShowBluetoothFullLyric />
          </>
        ) : null}
        {Platform.OS === 'android' ? <IsShowCarwithLyric /> : null}
        <IsShowNotificationImage />
        <IsShowLyricTranslation />
        <IsShowLyricRoma />
        <IsS2T />
        <MaxCache />
      </SubTitle>
      <AdditionalOptions />
      <SubTitle title={t('setting_advanced_group_search_list')}>
        <IsShowHotSearch />
        <IsShowHistorySearch />
        <IsClickPlayList />
        <IsShowAlbumName />
        <IsShowInterval />
      </SubTitle>
      <AddMusicLocationType />
    </Section>
  )
})
