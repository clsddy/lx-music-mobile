import { initSetting, showPactModal } from '@/core/common'
import registerPlaybackService from '@/plugins/player/service'
import initTheme from './theme'
import initI18n from './i18n'
import initUserApi from './userApi'
import initPlayer from './player'
import dataInit from './dataInit'
import initSync from './sync'
import initCommonState from './common'
import { initDeeplink } from './deeplink'
import { setApiSource } from '@/core/apiSource'
import commonActions from '@/store/common/action'
import settingState from '@/store/setting/state'
import { checkUpdate } from '@/core/version'
import { bootLog } from '@/utils/bootLog'
import { cheatTip } from '@/utils/tools'
import { initializeMediaRepository } from '@/core/mediaLibrary'
import { maybePromptForExternalDownloadFolder } from '@/core/mediaLibrary/onboarding'
import { flushSettingsSnapshotWrite } from '@/core/settingsSync'
import { AppState } from 'react-native'

let isFirstPush = true
let isDownloadPromptListenerRegistered = false
let isAppStateListenerRegistered = false
const registerSettingsFlush = () => {
  if (isAppStateListenerRegistered) return
  isAppStateListenerRegistered = true
  AppState.addEventListener('change', (state) => {
    if (state !== 'active') void flushSettingsSnapshotWrite()
  })
}
const handlePushedHomeScreen = async() => {
  registerSettingsFlush()
  if (!isDownloadPromptListenerRegistered) {
    isDownloadPromptListenerRegistered = true
    global.state_event.on('configUpdated', (keys, settings) => {
      if (keys.includes('common.isAgreePact') && settings['common.isAgreePact'] === true) {
        void maybePromptForExternalDownloadFolder()
      }
    })
  }
  await cheatTip()
  if (settingState.setting['common.isAgreePact']) {
    if (isFirstPush) {
      isFirstPush = false
      void checkUpdate()
      void initDeeplink()
      void maybePromptForExternalDownloadFolder()
    }
  } else {
    if (isFirstPush) isFirstPush = false
    showPactModal()
  }
}

let isInited = false
export default async() => {
  if (isInited) return handlePushedHomeScreen
  bootLog('Initing...')
  commonActions.setFontSize(global.lx.fontSize)
  bootLog('Font size changed.')
  const setting = await initSetting()
  bootLog('Setting inited.')
  // console.log(setting)

  await initTheme(setting)
  bootLog('Theme inited.')
  await initI18n(setting)
  bootLog('I18n inited.')

  await initUserApi(setting)
  bootLog('User Api inited.')

  setApiSource(setting['common.apiSource'])
  bootLog('Api inited.')

  const mediaRepositoryInit = initializeMediaRepository().catch((error) => {
    console.warn('Media repository initialization failed', error)
  })

  registerPlaybackService()
  bootLog('Playback Service Registered.')
  await Promise.all([mediaRepositoryInit, initPlayer(setting)])
  bootLog('Media repository inited.')
  bootLog('Player inited.')
  await dataInit(setting)
  bootLog('Data inited.')
  await initCommonState(setting)
  bootLog('Common State inited.')

  void initSync(setting)
  bootLog('Sync inited.')

  // syncSetting()

  isInited ||= true

  return handlePushedHomeScreen
}
