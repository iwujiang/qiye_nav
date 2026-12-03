import {getStore} from '../core/store'
import {runScheduledWebdav} from '../core/webdav'

export default defineNitroPlugin(nitro=>{
 let pending:Promise<void>|undefined,stopped=false
 const tick=()=>{if(stopped||pending)return;pending=runScheduledWebdav(getStore()).catch(()=>{console.error('[qiye] WebDAV 自动备份调度失败')}).finally(()=>{pending=undefined})}
 const timer=setInterval(tick,30000)
 timer.unref()
 tick()
 nitro.hooks.hook('close',async()=>{stopped=true;clearInterval(timer);await pending})
})
