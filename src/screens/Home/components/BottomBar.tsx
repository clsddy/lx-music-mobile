import { memo, useEffect, useRef } from 'react'
import { TouchableOpacity, View } from 'react-native'
import type { NAV_ID_Type } from '@/config/constant'
import { setNavActiveId } from '@/core/common'
import { useI18n } from '@/lang'
import { useNavActiveId } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { createStyle } from '@/utils/tools'
import { BorderWidths } from '@/theme'
import {
  HOME_PRIMARY_NAV,
  getHomePrimaryId,
  getHomePrimaryTarget,
  isDiscoverNavId,
  type HomePrimaryId,
  type HomePrimaryTitleKey,
} from '../navigation'

interface BarItemProps {
  id: HomePrimaryId
  icon: typeof HOME_PRIMARY_NAV[number]['icon']
  titleKey: HomePrimaryTitleKey
  active: boolean
  onPress: (id: HomePrimaryId) => void
}

const BarItem = ({ id, icon, titleKey, active, onPress }: BarItemProps) => {
  const theme = useTheme()
  const t = useI18n()

  const handlePress = () => {
    if (active) return
    onPress(id)
  }

  return (
    <TouchableOpacity
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={t(titleKey)}
      testID={`home-tab-${id}`}
      style={[
        styles.item,
        active ? { backgroundColor: theme['c-primary-light-700-alpha-500'] } : null,
      ]}
      onPress={handlePress}
      activeOpacity={0.75}
    >
      <Icon
        name={icon}
        size={20}
        color={active ? theme['c-primary-font-active'] : theme['c-font-label']}
      />
      <Text
        style={styles.label}
        size={12}
        color={active ? theme['c-primary-font-active'] : theme['c-font-label']}
        numberOfLines={1}
      >
        {t(titleKey)}
      </Text>
    </TouchableOpacity>
  )
}

export default memo(() => {
  const theme = useTheme()
  const activeId = useNavActiveId()
  const activePrimaryId = getHomePrimaryId(activeId)
  const lastDiscoverNavId = useRef<NAV_ID_Type>(isDiscoverNavId(activeId) ? activeId : 'nav_search')

  useEffect(() => {
    if (isDiscoverNavId(activeId)) lastDiscoverNavId.current = activeId
  }, [activeId])

  const handlePress = (id: HomePrimaryId) => {
    setNavActiveId(getHomePrimaryTarget(id, lastDiscoverNavId.current))
  }

  return (
    <View style={[
      styles.container,
      {
        borderTopColor: theme['c-border-background'],
        backgroundColor: theme['c-content-background'],
      },
    ]}>
      {HOME_PRIMARY_NAV.map(item => (
        <BarItem
          key={item.id}
          id={item.id}
          icon={item.icon}
          titleKey={item.titleKey}
          active={activePrimaryId == item.id}
          onPress={handlePress}
        />
      ))}
    </View>
  )
})

const styles = createStyle({
  container: {
    borderTopWidth: BorderWidths.normal,
    flexDirection: 'row',
    paddingHorizontal: 10,
    paddingTop: 7,
    paddingBottom: 7,
    justifyContent: 'space-around',
    alignItems: 'center',
  },
  item: {
    flex: 1,
    minHeight: 48,
    marginHorizontal: 4,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    marginTop: 2,
  },
})
