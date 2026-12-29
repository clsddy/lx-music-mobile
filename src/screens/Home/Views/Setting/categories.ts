export const SETTING_SCREENS = [
  'basic',
  'player',
  'download',
  'advanced',
  'backup',
  'sync',
  'other',
  'lyric_desktop',
  'version',
  'about',
] as const

export type SettingScreenIds = typeof SETTING_SCREENS[number]

export const SETTING_GROUPS = [
  {
    titleKey: 'setting_group_common',
    ids: ['basic', 'player', 'download'],
  },
  {
    titleKey: 'setting_group_more',
    ids: ['advanced', 'backup', 'sync', 'other', 'lyric_desktop'],
  },
  {
    titleKey: 'setting_group_about',
    ids: ['version', 'about'],
  },
] as const satisfies ReadonlyArray<{
  titleKey: 'setting_group_common' | 'setting_group_more' | 'setting_group_about'
  ids: readonly SettingScreenIds[]
}>

export const SETTING_CATEGORY_ICONS: Record<SettingScreenIds, string> = {
  basic: 'setting',
  player: 'play',
  download: 'download-2',
  advanced: 'slider',
  backup: 'available_updates',
  sync: 'list-loop',
  other: 'dots-vertical',
  lyric_desktop: 'lyric-on',
  version: 'available_updates',
  about: 'help',
}
