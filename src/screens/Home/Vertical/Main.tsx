import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { View } from 'react-native'
import PagerView, { type PageScrollStateChangedNativeEvent, type PagerViewOnPageSelectedEvent } from 'react-native-pager-view'

import Discover from '../Views/Discover'
import Mylist from '../Views/Mylist'
import Download from '../Views/Download'
import Setting from '../Views/Setting'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import settingState from '@/store/setting/state'
import { setNavActiveId } from '@/core/common'
import { createStyle } from '@/utils/tools'
import type { NAV_ID_Type } from '@/config/constant'
import {
  getHomePrimaryId,
  getHomePrimaryTarget,
  isDiscoverNavId,
  type HomePrimaryId,
} from '../navigation'

const primaryIndexMap: Record<HomePrimaryId, number> = {
  discover: 0,
  library: 1,
  download: 2,
  settings: 3,
}
const indexMap: HomePrimaryId[] = ['discover', 'library', 'download', 'settings']

const LazyPage = ({ active, children }: { active: boolean, children: ReactNode }) => {
  const [mounted, setMounted] = useState(active)

  useEffect(() => {
    if (active) setMounted(true)
  }, [active])

  return mounted ? children : null
}

const Main = () => {
  const pagerViewRef = useRef<ComponentRef<typeof PagerView>>(null)
  const [activePrimaryId, setActivePrimaryId] = useState(getHomePrimaryId(commonState.navActiveId))
  const [scrollEnabled, setScrollEnabled] = useState(settingState.setting['common.homePageScroll'])
  const activeIndexRef = useRef(primaryIndexMap[activePrimaryId])
  const lastDiscoverNavId = useRef<NAV_ID_Type>(
    isDiscoverNavId(commonState.navActiveId) ? commonState.navActiveId : 'nav_search',
  )

  const handleNavIdUpdate = useCallback((id: CommonState['navActiveId']) => {
    if (isDiscoverNavId(id)) lastDiscoverNavId.current = id
    const primaryId = getHomePrimaryId(id)
    setActivePrimaryId(primaryId)
  }, [])

  useEffect(() => {
    const targetIndex = primaryIndexMap[activePrimaryId]
    if (activeIndexRef.current == targetIndex) return
    let cancelled = false
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    const attempt = (remaining: number) => {
      if (cancelled || activeIndexRef.current == targetIndex) return
      pagerViewRef.current?.setPageWithoutAnimation(targetIndex)
      if (remaining > 0) {
        retryTimer = setTimeout(() => { attempt(remaining - 1) }, 200)
      }
    }
    const raf = requestAnimationFrame(() => { attempt(2) })
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      if (retryTimer) clearTimeout(retryTimer)
    }
  }, [activePrimaryId])

  useEffect(() => {
    const handleConfigUpdate = (keys: Array<keyof LX.AppSetting>, setting: Partial<LX.AppSetting>) => {
      if (!keys.includes('common.homePageScroll')) return
      setScrollEnabled(setting['common.homePageScroll']!)
    }
    const handleHomePageScrollEnabled = (enabled: boolean) => {
      setScrollEnabled(enabled ? settingState.setting['common.homePageScroll'] : false)
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)
    global.state_event.on('configUpdated', handleConfigUpdate)
    global.app_event.on('changeHomePageScrollEnabled', handleHomePageScrollEnabled)
    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
      global.state_event.off('configUpdated', handleConfigUpdate)
      global.app_event.off('changeHomePageScrollEnabled', handleHomePageScrollEnabled)
    }
  }, [handleNavIdUpdate])

  const onPageSelected = useCallback(({ nativeEvent }: PagerViewOnPageSelectedEvent) => {
    activeIndexRef.current = nativeEvent.position
    const primaryId = indexMap[nativeEvent.position]
    setActivePrimaryId(primaryId)
    if (getHomePrimaryId(commonState.navActiveId) == primaryId) return
    setNavActiveId(getHomePrimaryTarget(primaryId, lastDiscoverNavId.current))
  }, [])

  const onPageScrollStateChanged = useCallback(({ nativeEvent }: PageScrollStateChangedNativeEvent) => {
    const idle = nativeEvent.pageScrollState == 'idle'
    if (global.lx.homePagerIdle != idle) global.lx.homePagerIdle = idle
  }, [])

  const component = useMemo(() => (
    <PagerView
      ref={pagerViewRef}
      initialPage={activeIndexRef.current}
      offscreenPageLimit={1}
      onPageSelected={onPageSelected}
      onPageScrollStateChanged={onPageScrollStateChanged}
      scrollEnabled={scrollEnabled}
      style={styles.pagerView}
    >
      <View collapsable={false} key="discover" style={styles.pageStyle}>
        <LazyPage active={activePrimaryId == 'discover'}>
          <Discover />
        </LazyPage>
      </View>
      <View collapsable={false} key="library" style={styles.pageStyle}>
        <LazyPage active={activePrimaryId == 'library'}>
          <Mylist />
        </LazyPage>
      </View>
      <View collapsable={false} key="download" style={styles.pageStyle}>
        <LazyPage active={activePrimaryId == 'download'}>
          <Download />
        </LazyPage>
      </View>
      <View collapsable={false} key="settings" style={styles.pageStyle}>
        <LazyPage active={activePrimaryId == 'settings'}>
          <Setting />
        </LazyPage>
      </View>
    </PagerView>
  ), [activePrimaryId, onPageScrollStateChanged, onPageSelected, scrollEnabled])

  return component
}

const styles = createStyle({
  pagerView: {
    flex: 1,
    overflow: 'hidden',
  },
  pageStyle: {
    flex: 1,
    width: '100%',
    overflow: 'hidden',
  },
})

export default Main
