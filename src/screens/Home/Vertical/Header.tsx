import { View } from 'react-native'

import { useNavActiveId, useStatusbarHeight } from '@/store/common/hook'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import StatusBar from '@/components/common/StatusBar'
import { scaleSizeH } from '@/utils/pixelRatio'
import { HEADER_HEIGHT } from '@/config/constant'
import DiscoverTabs from '@/screens/Home/Views/Discover/DiscoverTabs'
import { getHomePrimaryTitleKey, isDiscoverNavId } from '../navigation'
import { Touch } from '@/theme/tokens'

export default () => {
  const id = useNavActiveId()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const isDiscover = isDiscoverNavId(id)

  return (
    <>
      <StatusBar />
      <View style={{
        ...styles.container,
        height: Math.max(scaleSizeH(HEADER_HEIGHT + 6), Touch.minTarget) + statusBarHeight,
        paddingTop: statusBarHeight,
      }}>
        {isDiscover
          ? <DiscoverTabs />
          : (
              <View style={styles.left}>
                <Text style={styles.title} size={20}>{t(getHomePrimaryTitleKey(id))}</Text>
              </View>
            )}
      </View>
    </>
  )
}

const styles = createStyle({
  container: {
    paddingRight: 5,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  left: {
    flex: 1,
    flexDirection: 'row',
    paddingLeft: 5,
    alignItems: 'center',
    height: '100%',
  },
  title: {
    paddingLeft: 14,
    paddingRight: 16,
  },
})
