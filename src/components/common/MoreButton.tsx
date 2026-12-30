import { memo, useRef } from 'react'
import { type View } from 'react-native'
import IconButton, { type IconButtonProps } from './IconButton'
import type { Position } from './Menu'

export interface MoreButtonProps extends Omit<IconButtonProps, 'name' | 'onPress'> {
  label: string
  onShowMenu: (position: Position) => void
}

export default memo(({ onShowMenu, ...props }: MoreButtonProps) => {
  const buttonRef = useRef<View>(null)

  const handlePress = () => {
    buttonRef.current?.measure((fx, fy, width, height, px, py) => {
      onShowMenu({
        x: Math.ceil(px),
        y: Math.ceil(py),
        w: Math.ceil(width),
        h: Math.ceil(height),
      })
    })
  }

  return (
    <IconButton
      ref={buttonRef}
      name="dots-vertical"
      onPress={handlePress}
      {...props}
    />
  )
})
