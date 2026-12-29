import { Platform } from 'react-native'
import { getDownloadRootPrompted, saveDownloadRootPrompted } from '@/utils/data'
import { confirmDialog, toast } from '@/utils/tools'
import { getManualLibrary } from './runtime'

export const maybePromptForExternalDownloadFolder = async() => {
  if (Platform.OS !== 'ios') return
  if (await getDownloadRootPrompted()) return
  const manual = await getManualLibrary()
  if (manual.getExternalStatus().configured) return
  await saveDownloadRootPrompted()
  const choose = await confirmDialog({
    title: global.i18n.t('download_external_prompt_title'),
    message: global.i18n.t('download_external_prompt_message'),
    confirmButtonText: global.i18n.t('download_external_prompt_confirm'),
    cancelButtonText: global.i18n.t('download_external_prompt_later'),
  })
  if (!choose) return
  try {
    await manual.chooseExternalRoot()
  } catch {
    toast(global.i18n.t('setting_download_external_unavailable'), 'long')
  }
}
