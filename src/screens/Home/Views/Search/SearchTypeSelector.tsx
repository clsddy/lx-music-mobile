import { useEffect, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { type SearchType } from '@/store/search/state'
import { useI18n } from '@/lang'
import { getSearchSetting } from '@/utils/data'
import SegmentedTabs from '@/components/common/SegmentedTabs'
import { Space } from '@/theme/tokens'

const SEARCH_TYPE_LIST = [
  'music',
  'songlist',
] as const

export default () => {
  const t = useI18n()
  const [type, setType] = useState<SearchType>('music')

  useEffect(() => {
    void getSearchSetting().then(info => {
      setType(info.type)
    })
  }, [])

  const items = useMemo(() => {
    return SEARCH_TYPE_LIST.map(id => ({ id, label: t(`search_type_${id}`) }))
  }, [t])

  const handleTypeChange = (id: string) => {
    const nextType = id as SearchType
    setType(nextType)
    global.app_event.searchTypeChanged(nextType)
  }

  return (
    <View style={styles.container}>
      <SegmentedTabs
        items={items}
        activeId={type}
        onChange={handleTypeChange}
        testIDPrefix="search-type"
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
  },
})
