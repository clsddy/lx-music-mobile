import { View, StyleSheet, type ViewStyle } from 'react-native'
import Text from './Text'
import Button from './Button'
import Loading from './Loading'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { Space, Touch } from '@/theme/tokens'

export type ListStateKind = 'loading' | 'error' | 'empty'

export default ({ kind, onRetry, style }: {
  kind: ListStateKind
  onRetry?: () => void
  style?: ViewStyle
}) => {
  const theme = useTheme()
  const t = useI18n()
  return (
    <View style={[styles.container, style]}>
      {kind === 'loading'
        ? <Loading label={t('list_loading')} />
        : null}
      {kind === 'empty'
        ? <Text color={theme['c-font-label']} size={14}>{t('list_empty')}</Text>
        : null}
      {kind === 'error'
        ? (
            <Button style={styles.retryBtn} accessibilityLabel={t('list_retry')} onPress={onRetry}>
              <Text color={theme['c-font-label']} size={14} style={styles.errorText}>{t('list_error')}</Text>
              <Text color={theme['c-primary-font-active']} size={14}>{t('list_retry')}</Text>
            </Button>
          )
        : null}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    minHeight: Touch.minTarget,
    paddingVertical: Space.xl,
    paddingHorizontal: Space.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryBtn: {
    minHeight: Touch.minTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorText: {
    marginBottom: Space.xs,
    textAlign: 'center',
  },
})
