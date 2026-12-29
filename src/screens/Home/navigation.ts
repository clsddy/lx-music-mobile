import type { NAV_ID_Type } from '@/config/constant'

export const HOME_PRIMARY_NAV = [
  {
    id: 'discover',
    icon: 'search-2',
    titleKey: 'nav_discover',
    navIds: ['nav_search', 'nav_songlist', 'nav_top'],
  },
  {
    id: 'library',
    icon: 'love',
    titleKey: 'nav_library',
    navIds: ['nav_love'],
  },
  {
    id: 'download',
    icon: 'download-2',
    titleKey: 'nav_download',
    navIds: ['nav_download'],
  },
  {
    id: 'settings',
    icon: 'setting',
    titleKey: 'nav_setting',
    navIds: ['nav_setting'],
  },
] as const

export type HomePrimaryId = typeof HOME_PRIMARY_NAV[number]['id']
export type HomePrimaryTitleKey = typeof HOME_PRIMARY_NAV[number]['titleKey']

export const DISCOVER_NAV_IDS = HOME_PRIMARY_NAV[0].navIds

export const isDiscoverNavId = (id: NAV_ID_Type): id is typeof DISCOVER_NAV_IDS[number] => {
  return (DISCOVER_NAV_IDS as readonly NAV_ID_Type[]).includes(id)
}

export const getHomePrimaryId = (id: NAV_ID_Type): HomePrimaryId => {
  for (const item of HOME_PRIMARY_NAV) {
    if ((item.navIds as readonly NAV_ID_Type[]).includes(id)) return item.id
  }
  return 'discover'
}

export const getHomePrimaryTitleKey = (id: NAV_ID_Type): HomePrimaryTitleKey => {
  const primaryId = getHomePrimaryId(id)
  return HOME_PRIMARY_NAV.find(item => item.id == primaryId)!.titleKey
}

export const getHomePrimaryTarget = (
  id: HomePrimaryId,
  lastDiscoverNavId: NAV_ID_Type,
): NAV_ID_Type => {
  if (id == 'discover' && isDiscoverNavId(lastDiscoverNavId)) return lastDiscoverNavId
  return HOME_PRIMARY_NAV.find(item => item.id == id)!.navIds[0]
}
