import { forwardRef, memo } from 'react'
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { Icon } from './Icon'
import { useTheme } from '@/store/theme/hook'
import { IconSize, Touch } from '@/theme/tokens'

export type IconButtonVariant = 'plain' | 'filled' | 'danger'

export interface IconButtonProps {
  name: string
  label: string
  onPress?: () => void
  onLongPress?: () => void
  disabled?: boolean
  variant?: IconButtonVariant
  size?: number
  color?: string
  style?: StyleProp<ViewStyle>
  testID?: string
}

const INNER_SIZE = 28
const styles = StyleSheet.create({
  root: {
    minWidth: Touch.minTarget,
    minHeight: Touch.minTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inner: {
    width: INNER_SIZE,
    height: INNER_SIZE,
    borderRadius: INNER_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
})

export default memo(forwardRef<View, IconButtonProps>(({
  name,
  label,
  onPress,
  onLongPress,
  disabled = false,
  variant = 'plain',
  size = IconSize.sm,
  color,
  style,
  testID,
}, ref) => {
  const theme = useTheme()
  const backgroundColor = variant == 'filled'
    ? theme['c-button-background']
    : variant == 'danger'
      ? theme['c-primary-background-hover']
      : undefined
  const iconColor = color ?? (variant == 'filled' ? theme['c-button-font'] : theme['c-font'])

  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      testID={testID}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.root,
        { opacity: disabled ? 0.4 : pressed ? 0.6 : 1 },
        style,
      ]}
    >
      <View style={[styles.inner, backgroundColor ? { backgroundColor } : null]}>
        <Icon name={name} size={size} color={iconColor} />
      </View>
    </Pressable>
  )
}))
