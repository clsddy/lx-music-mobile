import { action, state } from '@/store/userApi'
import { addUserApi, getUserApiList, getUserApiScript, removeUserApi as removeUserApiFromStore, setUserApiAllowShowUpdateAlert as setUserApiAllowShowUpdateAlertFromStore } from '@/utils/data'
import { destroy, loadScript } from '@/utils/nativeModules/userApi'
import { log as writeLog } from '@/utils/log'
import { sha256Hex } from '@/utils/sha256'
import { getSourceArchiveFileName, normalizeSourceScript } from './mediaLibrary/sourceArchive'
import { archiveSourceScript, removeArchivedSourceScript } from './mediaLibrary/sourceArchiveExternal'
import {
  addPendingSourceArchiveRemoval,
  removePendingSourceArchiveRemoval,
} from './mediaLibrary/sourceArchiveState'

export const MAX_USER_API_COUNT = 20

let userApiQueue: Promise<void> = Promise.resolve()
export const enqueueUserApiOperation = async<T>(operation: () => Promise<T>): Promise<T> => {
  const run = userApiQueue.then(operation, operation)
  userApiQueue = run.then(() => undefined, () => undefined)
  return await run
}

export const setUserApiInQueue = async(apiId: string) => {
  global.lx.qualityList = {}
  setUserApiStatus(false, 'initing')
  const target = state.list.find(api => api.id === apiId)
  if (!target) throw new Error('api not found')
  const script = await getUserApiScript(target.id)
  loadScript({ ...target, script })
  await archiveSourceScript(target, script)
}

export const setUserApi = async(apiId: string) => {
  await enqueueUserApiOperation(async() => {
    await setUserApiInQueue(apiId)
  })
}

export const destroyUserApi = () => {
  destroy()
}


export const setUserApiStatus: typeof action['setStatus'] = (status, message) => {
  action.setStatus(status, message)
}

export const setUserApiList: typeof action['setUserApiList'] = (list) => {
  action.setUserApiList(list)
}

export const importUserApiInQueue = async(script: string, options: { archive?: boolean } = {}) => {
  if (!state.list.length) action.setUserApiList(await getUserApiList())
  const normalized = normalizeSourceScript(script)
  const hash = sha256Hex(normalized)
  let existing = state.list.find(api => api.sourceHash === hash)
  if (!existing) {
    for (const api of state.list) {
      if (api.sourceHash === hash) {
        existing = api
        break
      }
      if (api.sourceHash) continue
      const saved = await getUserApiScript(api.id)
      if (saved && sha256Hex(normalizeSourceScript(saved)) === hash) {
        existing = api
        break
      }
    }
  }
  if (existing) {
    if (options.archive !== false) await archiveSourceScript(existing, normalized)
    return existing
  }
  if (state.list.length >= MAX_USER_API_COUNT) throw new Error(global.i18n.t('user_api_max_tip'))
  const info = await addUserApi(normalized)
  action.addUserApi(info)
  if (options.archive !== false) await archiveSourceScript(info, normalized)
  return info
}

export const importUserApi = async(script: string, options: { archive?: boolean } = {}) => {
  return await enqueueUserApiOperation(async() => {
    return await importUserApiInQueue(script, options)
  })
}

export const removeUserApi = async(ids: string[]) => {
  await enqueueUserApiOperation(async() => {
    const targets = state.list.filter(api => ids.includes(api.id))
    const archiveTargets = await Promise.all(targets.map(async(api) => ({
      api,
      script: await getUserApiScript(api.id),
    })))
    const list = await removeUserApiFromStore(ids)
    action.setUserApiList(list)
    for (const target of archiveTargets) {
      if (!target.script) continue
      const normalized = normalizeSourceScript(target.script)
      const fileName = getSourceArchiveFileName(target.api, normalized)
      const result = await removeArchivedSourceScript(target.api, target.script)
      if (result === 'failed') {
        await addPendingSourceArchiveRemoval(fileName, sha256Hex(normalized))
      } else {
        await removePendingSourceArchiveRemoval(fileName)
      }
    }
  })
}

export const setUserApiAllowShowUpdateAlert = async(id: string, enable: boolean) => {
  await setUserApiAllowShowUpdateAlertFromStore(id, enable)
  action.setUserApiAllowShowUpdateAlert(id, enable)
}

export const log = {
  r_info(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    writeLog.info(...params)
  },
  r_warn(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    writeLog.warn(...params)
  },
  r_error(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    writeLog.error(...params)
  },
  log(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    if (global.lx.isEnableUserApiLog) writeLog.info(...params)
  },
  info(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    if (global.lx.isEnableUserApiLog) writeLog.info(...params)
  },
  warn(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    if (global.lx.isEnableUserApiLog) writeLog.warn(...params)
  },
  error(...params: any[]) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    if (global.lx.isEnableUserApiLog) writeLog.error(...params)
  },
}
