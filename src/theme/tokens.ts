// Hand-written design tokens. Values are unscaled design numbers and are
// scaled by createStyle / Text like the rest of the UI. Touch.minTarget is
// intentionally kept as a raw dp value and must not be passed through
// createStyle.

export const Space = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
} as const

export const Radius = {
  xs: 4,
  sm: 8,
  md: 10,
  lg: 14,
  pill: 999,
} as const

export const FontSize = {
  caption: 11,
  small: 12,
  body: 13,
  bodyLg: 14,
  title: 16,
  heading: 20,
} as const

export const IconSize = {
  sm: 14,
  md: 20,
  lg: 24,
} as const

export const Touch = {
  minTarget: 44,
} as const

export const Shadow = {
  card: {
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 3,
  },
} as const

export type FontSizeKey = keyof typeof FontSize
export type SpaceKey = keyof typeof Space
export type RadiusKey = keyof typeof Radius
