import { memo } from 'react'
import { StyleSheet, View } from 'react-native'
import SegmentedTabs from '@/components/common/SegmentedTabs'
import { useNavActiveId } from '@/store/common/hook'
import { useI18n } from '@/lang'
import { setNavActiveId } from '@/core/common'
import { DISCOVER_NAV_IDS, isDiscoverNavId } from '../../navigation'
import type { NAV_ID_Type } from '@/config/constant'
import { Space } from '@/theme/tokens'

type DiscoverNavId = typeof DISCOVER_NAV_IDS[number]

const tabMeta: Record<DiscoverNavId, { icon: string, label: 'nav_search' | 'discover_songlist' | 'nav_top' }> = {
  nav_search: { icon: 'search-2', label: 'nav_search' },
  nav_songlist: { icon: 'album', label: 'discover_songlist' },
  nav_top: { icon: 'leaderboard', label: 'nav_top' },
}

export default memo(() => {
  const t = useI18n()
  const activeId = useNavActiveId()
  const activeDiscoverId = isDiscoverNavId(activeId) ? activeId : 'nav_search'
  const items = DISCOVER_NAV_IDS.map(id => ({
    id,
    icon: tabMeta[id].icon,
    label: t(tabMeta[id].label),
  }))

  return (
    <View style={styles.container}>
      <SegmentedTabs
        items={items}
        activeId={activeDiscoverId}
        onChange={(id) => { setNavActiveId(id as NAV_ID_Type) }}
        testIDPrefix="discover-tab"
      />
    </View>
  )
})

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'row',
    paddingHorizontal: Space.sm,
  },
})
