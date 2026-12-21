import DesktopEntry from './os/DesktopEntry'
import {startSession} from './lib/offline'
startSession('local')
export default function App(){return <DesktopEntry onLogout={()=>location.reload()}/>}
