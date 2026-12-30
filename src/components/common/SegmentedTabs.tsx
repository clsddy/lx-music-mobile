import { memo } from 'react'
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { Icon } from './Icon'
import Text from './Text'
import { useTheme } from '@/store/theme/hook'
import { IconSize, Radius, Space, Touch } from '@/theme/tokens'

export interface SegmentedTabItem {
  id: string
  label: string
  icon?: string
}

export interface SegmentedTabsProps {
  items: readonly SegmentedTabItem[]
  activeId: string
  onChange: (id: string) => void
  testIDPrefix?: string
  style?: StyleProp<ViewStyle>
}

export default memo(({ items, activeId, onChange, testIDPrefix, style }: SegmentedTabsProps) => {
  const theme = useTheme()

  return (
    <View style={[styles.container, style]}>
      {items.map(item => {
        const active = item.id == activeId
        const color = active ? theme['c-primary-font-active'] : theme['c-font-label']
        return (
          <Pressable
            key={item.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={item.label}
            testID={testIDPrefix ? `${testIDPrefix}-${item.id}` : undefined}
            onPress={() => { onChange(item.id) }}
            style={({ pressed }) => [
              styles.tab,
              { backgroundColor: active ? theme['c-primary-light-700-alpha-500'] : undefined },
              pressed ? styles.pressed : null,
            ]}
          >
            {item.icon ? <Icon name={item.icon} size={IconSize.sm + 3} color={color} /> : null}
            <Text
              style={item.icon ? styles.labelWithIcon : undefined}
              variant="bodyLg"
              color={color}
              numberOfLines={1}
            >
              {item.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
})

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  tab: {
    flex: 1,
    minHeight: Touch.minTarget,
    marginHorizontal: 3,
    borderRadius: Radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xs,
  },
  pressed: {
    opacity: 0.7,
  },
  labelWithIcon: {
    marginLeft: 6,
  },
})
