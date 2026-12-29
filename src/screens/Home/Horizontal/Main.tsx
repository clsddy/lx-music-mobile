import { useMemo } from 'react'
import Discover from '../Views/Discover'
import Mylist from '../Views/Mylist'
import Download from '../Views/Download'
import Setting from '../Views/Setting'
import { useNavActiveId } from '@/store/common/hook'
import { getHomePrimaryId } from '../navigation'


const Main = () => {
  const id = getHomePrimaryId(useNavActiveId())

  const component = useMemo(() => {
    switch (id) {
      case 'library': return <Mylist />
      case 'download': return <Download />
      case 'settings': return <Setting />
      case 'discover':
      default: return <Discover />
    }
  }, [id])

  return component
}


export default Main

