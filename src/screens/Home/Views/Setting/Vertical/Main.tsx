import { memo, useCallback, useState } from 'react'
import { ScrollView, TouchableOpacity, View } from 'react-native'

import { useTheme } from '@/store/theme/hook'
import commonState from '@/store/common/state'
import { useI18n } from '@/lang'
import { useBackHandler } from '@/utils/hooks/useBackHandler'
import { createStyle } from '@/utils/tools'
import { BorderWidths } from '@/theme'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import SettingContent from '../Main'
import {
  SETTING_CATEGORY_ICONS,
  SETTING_GROUPS,
  type SettingScreenIds,
} from '../categories'
import { handleSettingDetailBack } from './backHandler'

const CategoryRow = memo(({
  id,
  onPress,
}: {
  id: SettingScreenIds
  onPress: (id: SettingScreenIds) => void
}) => {
  const theme = useTheme()
  const t = useI18n()

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={t(`setting_${id}`)}
      testID={`setting-category-${id}`}
      style={{ ...styles.row, borderBottomColor: theme['c-border-background'] }}
      onPress={() => { onPress(id) }}
      activeOpacity={0.7}
    >
      <View style={{ ...styles.iconBox, backgroundColor: theme['c-primary-light-700-alpha-500'] }}>
        <Icon name={SETTING_CATEGORY_ICONS[id]} size={19} color={theme['c-primary-font-active']} />
      </View>
      <View style={styles.rowText}>
        <Text size={16} numberOfLines={1}>{t(`setting_${id}`)}</Text>
        <Text
          style={styles.description}
          size={12}
          color={theme['c-font-label']}
          numberOfLines={2}
        >
          {t(`setting_desc_${id}`)}
        </Text>
      </View>
      <Icon name="chevron-right" size={16} color={theme['c-font-label']} />
    </TouchableOpacity>
  )
})

export default () => {
  const theme = useTheme()
  const t = useI18n()
  const [activeId, setActiveId] = useState<SettingScreenIds | null>(null)

  const handleOpen = useCallback((id: SettingScreenIds) => {
    global.lx.settingActiveId = id
    setActiveId(id)
  }, [])

  const handleBack = useCallback(() => {
    setActiveId(null)
  }, [])

  useBackHandler(useCallback(() => {
    return handleSettingDetailBack(activeId, commonState.navActiveId, handleBack)
  }, [activeId, handleBack]))

  if (activeId) {
    return (
      <View style={styles.container}>
        <View style={{ ...styles.detailHeader, borderBottomColor: theme['c-border-background'] }}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t('back')}
            testID="setting-detail-back"
            style={styles.backButton}
            onPress={handleBack}
          >
            <Icon name="back-2" size={19} color={theme['c-font']} />
          </TouchableOpacity>
          <Text size={16} numberOfLines={1}>{t('back')}</Text>
        </View>
        <ScrollView
          keyboardShouldPersistTaps={'always'}
          contentContainerStyle={styles.detailContent}
        >
          <SettingContent />
        </ScrollView>
      </View>
    )
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.listContent}
      keyboardShouldPersistTaps={'always'}
    >
      {SETTING_GROUPS.map(group => (
        <View key={group.titleKey}>
          <Text
            style={styles.groupTitle}
            size={12}
            color={theme['c-font-label']}
          >
            {t(group.titleKey)}
          </Text>
          {group.ids.map(id => (
            <CategoryRow key={id} id={id} onPress={handleOpen} />
          ))}
        </View>
      ))}
    </ScrollView>
  )
}

const styles = createStyle({
  container: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 18,
  },
  groupTitle: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 8,
  },
  row: {
    minHeight: 70,
    paddingHorizontal: 16,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: BorderWidths.normal,
  },
  iconBox: {
    width: 38,
    height: 38,
    marginRight: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: {
    flex: 1,
    paddingRight: 10,
  },
  description: {
    marginTop: 2,
  },
  detailHeader: {
    height: 48,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 16,
    borderBottomWidth: BorderWidths.normal,
  },
  backButton: {
    width: 46,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailContent: {
    padding: 15,
    paddingBottom: 24,
  },
})
