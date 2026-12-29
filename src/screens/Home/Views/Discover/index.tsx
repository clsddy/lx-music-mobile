import { memo, useEffect, useState } from 'react'
import { TouchableOpacity, View } from 'react-native'

import type { NAV_ID_Type } from '@/config/constant'
import { DISCOVER_NAV_IDS } from '../../navigation'
import Search from '../Search'
import SongList from '../SongList'
import Leaderboard from '../Leaderboard'
import { setNavActiveId } from '@/core/common'
import { useNavActiveId } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { createStyle } from '@/utils/tools'
import { BorderWidths } from '@/theme'

type DiscoverNavId = typeof DISCOVER_NAV_IDS[number]

const tabMeta: Record<DiscoverNavId, { icon: string, label: 'nav_search' | 'discover_songlist' | 'nav_top' }> = {
  nav_search: { icon: 'search-2', label: 'nav_search' },
  nav_songlist: { icon: 'album', label: 'discover_songlist' },
  nav_top: { icon: 'leaderboard', label: 'nav_top' },
}

const DiscoverTab = ({
  id,
  active,
}: {
  id: DiscoverNavId
  active: boolean
}) => {
  const theme = useTheme()
  const t = useI18n()
  const meta = tabMeta[id]

  return (
    <TouchableOpacity
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={t(meta.label)}
      testID={`discover-tab-${id}`}
      style={[
        styles.tab,
        active ? { backgroundColor: theme['c-primary-light-700-alpha-500'] } : null,
      ]}
      onPress={() => { setNavActiveId(id) }}
      activeOpacity={0.75}
    >
      <Icon name={meta.icon} size={17} color={active ? theme['c-primary-font-active'] : theme['c-font-label']} />
      <Text
        style={styles.tabLabel}
        size={14}
        color={active ? theme['c-primary-font-active'] : theme['c-font-label']}
        numberOfLines={1}
      >
        {t(meta.label)}
      </Text>
    </TouchableOpacity>
  )
}

const DiscoverPage = ({ id, active }: { id: DiscoverNavId, active: boolean }) => {
  let page = <Search />
  if (id == 'nav_songlist') page = <SongList />
  else if (id == 'nav_top') page = <Leaderboard />

  return (
    <View
      pointerEvents={active ? 'auto' : 'none'}
      style={[styles.page, active ? null : styles.hiddenPage]}
    >
      {page}
    </View>
  )
}

export default memo(() => {
  const theme = useTheme()
  const activeId = useNavActiveId()
  const activeDiscoverId = (DISCOVER_NAV_IDS as readonly NAV_ID_Type[]).includes(activeId)
    ? activeId as DiscoverNavId
    : 'nav_search'
  const [mountedIds, setMountedIds] = useState<DiscoverNavId[]>(() => {
    const current = (DISCOVER_NAV_IDS as readonly NAV_ID_Type[]).includes(activeId)
      ? activeId as DiscoverNavId
      : 'nav_search'
    return [current]
  })

  useEffect(() => {
    if (!(DISCOVER_NAV_IDS as readonly NAV_ID_Type[]).includes(activeId)) return
    const id = activeId as DiscoverNavId
    setMountedIds(ids => ids.includes(id) ? ids : [...ids, id])
  }, [activeId])

  const visibleIds = mountedIds.includes(activeDiscoverId)
    ? mountedIds
    : [...mountedIds, activeDiscoverId]

  return (
    <View style={styles.container}>
      <View style={{ ...styles.tabs, borderBottomColor: theme['c-border-background'] }}>
        {DISCOVER_NAV_IDS.map(id => (
          <DiscoverTab key={id} id={id} active={activeDiscoverId == id} />
        ))}
      </View>
      <View style={styles.content}>
        {DISCOVER_NAV_IDS.map(id => {
          if (!visibleIds.includes(id)) return null
          return <DiscoverPage key={id} id={id} active={activeDiscoverId == id} />
        })}
      </View>
    </View>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
  },
  tabs: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderBottomWidth: BorderWidths.normal,
  },
  tab: {
    flex: 1,
    minHeight: 38,
    marginHorizontal: 3,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    marginLeft: 6,
  },
  content: {
    flex: 1,
  },
  page: {
    flex: 1,
  },
  hiddenPage: {
    display: 'none',
  },
})
