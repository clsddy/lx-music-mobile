export const handleSettingDetailBack = (
  activeId: string | null,
  navActiveId: string,
  onBack: () => void,
) => {
  if (!activeId || navActiveId !== 'nav_setting') return false
  onBack()
  return true
}
