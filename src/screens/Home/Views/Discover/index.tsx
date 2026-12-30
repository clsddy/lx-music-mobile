import { memo, useEffect, useState } from 'react'
import { View } from 'react-native'

import type { NAV_ID_Type } from '@/config/constant'
import { DISCOVER_NAV_IDS } from '../../navigation'
import Search from '../Search'
import SongList from '../SongList'
import Leaderboard from '../Leaderboard'
import { useNavActiveId } from '@/store/common/hook'
import { createStyle } from '@/utils/tools'

type DiscoverNavId = typeof DISCOVER_NAV_IDS[number]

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
      {DISCOVER_NAV_IDS.map(id => {
        if (!visibleIds.includes(id)) return null
        return <DiscoverPage key={id} id={id} active={activeDiscoverId == id} />
      })}
    </View>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
  },
  page: {
    flex: 1,
  },
  hiddenPage: {
    display: 'none',
  },
})
