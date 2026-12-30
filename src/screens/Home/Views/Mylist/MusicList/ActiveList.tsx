import { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from 'react'
import { View } from 'react-native'

import { Icon } from '@/components/common/Icon'
import IconButton from '@/components/common/IconButton'
import Button from '@/components/common/Button'
import { BorderWidths } from '@/theme'
import { useTheme } from '@/store/theme/hook'
import { useActiveListId, useListFetching } from '@/store/list/hook'
import listState from '@/store/list/state'
import { createStyle } from '@/utils/tools'
import { getListPrevSelectId } from '@/utils/data'
import { setActiveList } from '@/core/list'
import Text from '@/components/common/Text'
import { LIST_IDS } from '@/config/constant'
import Loading from '@/components/common/Loading'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'

export interface ActiveListProps {
  onShowSearchBar: () => void
  onScrollToTop: () => void
  onEnterSelectMode: () => void
}
export interface ActiveListType {
  setVisibleBar: (visible: boolean) => void
}

export default forwardRef<ActiveListType, ActiveListProps>(({ onShowSearchBar, onScrollToTop, onEnterSelectMode }, ref) => {
  const theme = useTheme()
  const t = useI18n()
  const currentListId = useActiveListId()
  const fetching = useListFetching(currentListId)
  const langId = useSettingValue('common.langId')
  const currentListName = useMemo(() => {
    switch (currentListId) {
      case LIST_IDS.TEMP:
        return global.i18n.t('list_name_temp')
      case LIST_IDS.DEFAULT:
        return global.i18n.t('list_name_default')
      case LIST_IDS.LOVE:
        return global.i18n.t('list_name_love')
      default:
        return listState.allList.find(l => l.id === currentListId)?.name ?? ''
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentListId, langId])
  const [visibleBar, setVisibleBar] = useState(true)

  useImperativeHandle(ref, () => ({
    setVisibleBar(visible) {
      setVisibleBar(visible)
    },
  }))

  const showList = () => {
    global.app_event.changeLoveListVisible(true)
  }

  useEffect(() => {
    void getListPrevSelectId().then((id) => {
      setActiveList(id)
    })
  }, [])

  return (
    <View style={{ ...styles.currentList, opacity: visibleBar ? 1 : 0, borderBottomColor: theme['c-border-background'] }}>
      <Button
        style={styles.currentListMain}
        accessibilityRole="button"
        accessibilityLabel={currentListName}
        onPress={showList}
      >
        <Icon style={styles.currentListIcon} color={theme['c-button-font']} name="chevron-right" size={12} />
        { fetching ? <Loading color={theme['c-button-font']} style={styles.loading} /> : null }
        <Text style={styles.currentListText} numberOfLines={1} color={theme['c-button-font']}>{currentListName}</Text>
      </Button>
      <IconButton
        name="checkbox-blank-outline"
        label={t('list_select_mode')}
        color={theme['c-button-font']}
        testID="music-list-select-mode"
        onPress={onEnterSelectMode}
      />
      <IconButton
        name="back-2"
        label={t('list_scroll_top')}
        color={theme['c-button-font']}
        style={styles.scrollTopBtn}
        testID="music-list-scroll-top"
        onPress={onScrollToTop}
      />
      <IconButton
        name="search-2"
        label={t('nav_search')}
        color={theme['c-button-font']}
        testID="music-list-search"
        onPress={onShowSearchBar}
      />
    </View>
  )
})


const styles = createStyle({
  currentList: {
    flexDirection: 'row',
    height: 44,
    alignItems: 'center',
    borderBottomWidth: BorderWidths.normal,
  },
  currentListMain: {
    flex: 1,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
  },
  currentListIcon: {
    paddingLeft: 15,
    paddingRight: 10,
  },
  currentListText: {
    flex: 1,
    paddingRight: 10,
  },
  loading: {
    marginRight: 5,
  },
  scrollTopBtn: {
    transform: [{ rotate: '90deg' }],
  },
})
