import { memo } from 'react'
import { Platform } from 'react-native'

import SavePath from './SavePath'
import DownloadQuality from './DownloadQuality'
import FileNameFormat from './FileNameFormat'
import AdditionalOptions from './AdditionalOptions'
import ManualLibraryFolder from './ManualLibraryFolder'
import KeepSandboxCopy from './KeepSandboxCopy'
import OnlineCacheSetting from './OnlineCacheSetting'

export default memo(() => {
  return (
    <>
      {Platform.OS === 'ios' ? <ManualLibraryFolder /> : <SavePath />}
      {Platform.OS === 'ios' ? <KeepSandboxCopy /> : null}
      {Platform.OS === 'ios' ? <OnlineCacheSetting /> : null}
      <DownloadQuality />
      <FileNameFormat />
      <AdditionalOptions />
    </>
  )
})
