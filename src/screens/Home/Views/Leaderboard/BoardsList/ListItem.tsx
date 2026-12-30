import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import Button from '@/components/common/Button'
import MoreButton from '@/components/common/MoreButton'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { type BoardItem } from '@/store/leaderboard/state'
import { Icon } from '@/components/common/Icon'

export interface ListItemProps {
  item: BoardItem
  index: number
  menuOpenIndex: number
  activeId: string
  onShowMenu: (id: string, name: string, index: number, position: { x: number, y: number, w: number, h: number }) => void
  onBoundChange: (item: BoardItem) => void
}

export default ({ item, activeId, index, menuOpenIndex, onBoundChange, onShowMenu }: ListItemProps) => {
  const theme = useTheme()
  const t = useI18n()
  const active = activeId == item.id

  return (
    <Button
      style={{ ...styles.row, backgroundColor: index == menuOpenIndex ? theme['c-button-background-active'] : undefined }}
      accessibilityRole="button"
      accessibilityLabel={item.name}
      onPress={() => { onBoundChange(item) }}
    >
      {
        active
          ? <Icon style={styles.listActiveIcon} name="chevron-right" size={12} color={theme['c-primary-font']} />
          : null
      }
      <Text style={styles.listName} size={14} textBreakStrategy="simple" color={active ? theme['c-primary-font-active'] : theme['c-font']} numberOfLines={1}>{item.name}</Text>
      <MoreButton
        label={t('more_actions')}
        testID={`board-more-${item.id}`}
        onShowMenu={position => { onShowMenu(item.id, item.name, index, position) }}
      />
    </Button>
  )
}

const styles = createStyle({
  row: {
    paddingLeft: 5,
    paddingRight: 2,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
  },
  listActiveIcon: {
    marginLeft: 3,
    textAlign: 'center',
  },
  listName: {
    flex: 1,
    paddingLeft: 6,
    paddingTop: 10,
    paddingBottom: 10,
  },
})
