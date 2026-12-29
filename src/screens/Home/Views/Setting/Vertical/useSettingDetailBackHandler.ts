import { useCallback } from 'react'

import commonState from '@/store/common/state'
import { useBackHandler } from '@/utils/hooks/useBackHandler'
import { handleSettingDetailBack } from './backHandler'

export const useSettingDetailBackHandler = (
  activeId: string | null,
  onBack: () => void,
) => {
  useBackHandler(useCallback(() => {
    return handleSettingDetailBack(activeId, commonState.navActiveId, onBack)
  }, [activeId, onBack]))
}
