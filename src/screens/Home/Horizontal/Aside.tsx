import { memo, useEffect, useRef } from 'react'
import { ScrollView, TouchableOpacity, View } from 'react-native'
import { useNavActiveId, useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { Icon } from '@/components/common/Icon'
import { confirmDialog, createStyle, exitApp as backHome } from '@/utils/tools'
import type { NAV_ID_Type } from '@/config/constant'
import { exitApp, setNavActiveId } from '@/core/common'
import { BorderWidths } from '@/theme'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import {
  HOME_PRIMARY_NAV,
  getHomePrimaryId,
  getHomePrimaryTarget,
  isDiscoverNavId,
  type HomePrimaryId,
  type HomePrimaryTitleKey,
} from '../navigation'

const NAV_WIDTH = 68

const styles = createStyle({
  container: {
    flexGrow: 0,
    // flex: 1,
    // alignItems: 'center',
    // justifyContent: 'center',
    // padding: 10,
    borderRightWidth: BorderWidths.normal,
    paddingBottom: 10,
    width: NAV_WIDTH,
  },
  header: {
    paddingTop: 15,
    paddingBottom: 15,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerText: {
    textAlign: 'center',
    marginLeft: 16,
  },
  menus: {
    flex: 1,
  },
  list: {
    paddingTop: 8,
    paddingBottom: 15,
  },
  menuItem: {
    flexDirection: 'row',
    height: 52,
    marginHorizontal: 10,
    marginBottom: 4,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconContent: {
    // width: 24,
    // backgroundColor: 'rgba(0, 0, 0, 0.2)',
    alignItems: 'center',
  },
  text: {
    paddingLeft: 15,
    // fontWeight: '500',
  },
})

const Header = () => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  return (
    <View style={{ paddingTop: statusBarHeight }}>
      <View style={styles.header}>
        <Icon name="logo" color={theme['c-primary-dark-100-alpha-300']} size={22} />
        {/* <Text style={styles.headerText} size={16} color={theme['c-primary-dark-100-alpha-300']}>LX Music</Text> */}
      </View>
    </View>
  )
}

type UtilityIdType = 'nav_exit' | 'back_home'

const PrimaryItem = ({ id, icon, titleKey, active, onPress }: {
  id: HomePrimaryId
  icon: string
  titleKey: HomePrimaryTitleKey
  active: boolean
  onPress: (id: HomePrimaryId) => void
}) => {
  const theme = useTheme()
  const t = useI18n()

  return (
    <TouchableOpacity
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={t(titleKey)}
      testID={`home-aside-${id}`}
      style={[
        styles.menuItem,
        active ? { backgroundColor: theme['c-primary-light-700-alpha-500'] } : null,
      ]}
      onPress={() => { if (!active) onPress(id) }}
    >
      <View style={styles.iconContent}>
        <Icon name={icon} size={21} color={active ? theme['c-primary-font-active'] : theme['c-font-label']} />
      </View>
    </TouchableOpacity>
  )
}

const UtilityItem = ({ id, icon, onPress }: {
  id: UtilityIdType
  icon: string
  onPress: (id: UtilityIdType) => void
}) => {
  const theme = useTheme()
  const t = useI18n()
  return (
    <TouchableOpacity
      style={styles.menuItem}
      accessibilityRole="button"
      accessibilityLabel={t(id)}
      testID={`home-aside-${id}`}
      onPress={() => { onPress(id) }}
    >
      <View style={styles.iconContent}>
        <Icon name={icon} size={20} color={theme['c-font-label']} />
      </View>
    </TouchableOpacity>
  )
}

export default memo(() => {
  const theme = useTheme()
  const showBackBtn = useSettingValue('common.showBackBtn')
  const showExitBtn = useSettingValue('common.showExitBtn')
  const activeId = useNavActiveId()
  const activePrimaryId = getHomePrimaryId(activeId)
  const lastDiscoverNavId = useRef<NAV_ID_Type>(isDiscoverNavId(activeId) ? activeId : 'nav_search')

  useEffect(() => {
    if (isDiscoverNavId(activeId)) lastDiscoverNavId.current = activeId
  }, [activeId])

  const handlePrimaryPress = (id: HomePrimaryId) => {
    setNavActiveId(getHomePrimaryTarget(id, lastDiscoverNavId.current))
  }

  const handleUtilityPress = (id: UtilityIdType) => {
    switch (id) {
      case 'nav_exit':
        void confirmDialog({
          message: global.i18n.t('exit_app_tip'),
          confirmButtonText: global.i18n.t('list_remove_tip_button'),
        }).then(isExit => {
          if (!isExit) return
          exitApp('Exit Btn')
        })
        return
      case 'back_home':
        backHome()
        break
    }
  }

  return (
    <View style={{ ...styles.container, borderRightColor: theme['c-border-background'] }}>
      <Header />
      <ScrollView style={styles.menus}>
        <View style={styles.list}>
          {HOME_PRIMARY_NAV.map(item => (
            <PrimaryItem
              key={item.id}
              id={item.id}
              icon={item.icon}
              titleKey={item.titleKey}
              active={activePrimaryId == item.id}
              onPress={handlePrimaryPress}
            />
          ))}
        </View>
      </ScrollView>
      {
        showBackBtn ? <UtilityItem id="back_home" icon="home" onPress={handleUtilityPress} /> : null
      }
      {
        showExitBtn ? <UtilityItem id="nav_exit" icon="exit2" onPress={handleUtilityPress} /> : null
      }
    </View>
  )
})

