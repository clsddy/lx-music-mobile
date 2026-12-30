import { useRef, useState } from 'react'
import { ScrollView, View } from 'react-native'
import NavList from './NavList'
import Main, { type MainType } from '../Main'
import { createStyle } from '@/utils/tools'
import { BorderWidths } from '@/theme'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import type { SettingScreenIds } from '../categories'

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'row',
    borderTopWidth: BorderWidths.normal,
  },
  nav: {
    height: '100%',
    width: '22%',
    borderRightWidth: BorderWidths.normal,
  },
  detail: {
    flex: 1,
  },
  detailHeader: {
    height: 48,
    justifyContent: 'center',
    paddingHorizontal: 15,
    borderBottomWidth: BorderWidths.normal,
  },
  main: {
    paddingLeft: 15,
    paddingRight: 15,
    paddingTop: 15,
    paddingBottom: 15,
    flex: 0,
  },
})

export default () => {
  const theme = useTheme()
  const t = useI18n()
  const mainRef = useRef<MainType>(null)
  const [activeId, setActiveId] = useState<SettingScreenIds>(global.lx.settingActiveId)

  return (
    <View style={{ ...styles.container, borderTopColor: theme['c-border-background'] }}>
      <View style={{ ...styles.nav, borderRightColor: theme['c-border-background'] }}>
        <NavList onChangeId={(id) => {
          setActiveId(id)
          mainRef.current?.setActiveId(id)
        }} />
      </View>
      <View style={styles.detail}>
        <View style={{ ...styles.detailHeader, borderBottomColor: theme['c-border-background'] }}>
          <Text accessibilityRole="header" size={16} numberOfLines={1}>{t(`setting_${activeId}`)}</Text>
        </View>
        <ScrollView keyboardShouldPersistTaps={'always'}>
          <View style={styles.main}>
            <Main ref={mainRef} />
          </View>
        </ScrollView>
      </View>
    </View>
  )
}
