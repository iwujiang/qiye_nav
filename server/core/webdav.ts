import { randomUUID } from 'node:crypto'
import { AppError, fail, type Store } from './store.ts'

interface WebdavConfig { url:string; directory:string; username:string; password:string; autoEnabled:boolean; backupDays:number; firstBackupAt:number }
import {createBackup} from './backup.ts'
export {backupTables,createBackup} from './backup.ts'
function config(store:Store):WebdavConfig{const saved=JSON.parse(store.one('SELECT data FROM webdav_config WHERE id=1')?.data||'{}');const legacyAnchor=saved.intervalAnchor?Math.floor((saved.intervalAnchor+7*3600000)/86400000)*86400000+17*3600000:0;const legacyDays=saved.autoMode==='interval'?Math.max(1,Math.ceil((saved.intervalValue||24)/(saved.intervalUnit==='days'?1:24))):1;return {url:saved.url||'',directory:typeof saved.directory==='string'?saved.directory.trim().split('/').filter(Boolean).join('/')||'qiye-backups':'qiye-backups',username:saved.username||'',password:saved.password||'',autoEnabled:saved.autoEnabled===true,backupDays:saved.backupDays??legacyDays,firstBackupAt:saved.firstBackupAt||legacyAnchor}}
export function webdavSettings(store:Store){const {password,...rest}=config(store);return {...rest,hasPassword:!!password,lastAutoBackup:store.one('SELECT day,started_at AS startedAt,status,filename,error FROM webdav_runs ORDER BY started_at DESC,rowid DESC LIMIT 1')||null}}
export function saveWebdav(store:Store,input:Record<string,unknown>){
 let url:URL;try{url=new URL(String(input.url||'').trim())}catch{fail(400,'请输入有效的 WebDAV 服务器地址')}
 if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)fail(400,'WebDAV 地址须为 HTTP/HTTPS 服务器地址，不含账号、查询参数或片段')
 if(typeof input.username!=='string'||!input.username.trim()||input.username.length>256||input.username.includes(':'))fail(400,'请输入有效的 WebDAV 用户名')
 if(input.password!==undefined&&typeof input.password!=='string')fail(400,'WebDAV 密码格式无效')
 const previous=config(store),password=input.password?String(input.password):previous.password
 if(!password||password.length>4096)fail(400,'请输入 WebDAV 密码或应用密码')
 const autoEnabled=input.autoEnabled===undefined?previous.autoEnabled:input.autoEnabled,backupDays=input.backupDays===undefined?previous.backupDays:input.backupDays
 if(typeof autoEnabled!=='boolean'||typeof backupDays!=='number'||!Number.isInteger(backupDays)||backupDays<1||backupDays>365)fail(400,'备份频率须为1至365天的整数')
 const now=Date.now(),dayMs=86400000,dayStart=Math.floor((now+8*3600000)/dayMs)*dayMs-8*3600000,todayAtOne=dayStart+3600000
 const firstBackupAt=(!previous.firstBackupAt||autoEnabled!==previous.autoEnabled||backupDays!==previous.backupDays)?(now<=todayAtOne?todayAtOne:todayAtOne+dayMs):previous.firstBackupAt
 const rawDirectory=input.directory===undefined?previous.directory:input.directory
 if(typeof rawDirectory!=='string'||rawDirectory.length>1000)fail(400,'请输入有效的备份目录')
 const parts=rawDirectory.trim().split('/').filter(Boolean)
 if(parts.some(part=>part==='.'||part==='..'||/[\\:#?%\x00-\x1f]/.test(part)))fail(400,'备份目录不能包含路径跳转、网址或特殊控制字符')
 const directory=parts.join('/')||'qiye-backups'
 url.pathname=url.pathname.replace(/\/+$/,'')+'/'
 store.run('INSERT INTO webdav_config(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',JSON.stringify({url:url.href,directory,username:input.username.trim(),password,autoEnabled,backupDays,firstBackupAt}))
 return webdavSettings(store)
}
async function request(settings:WebdavConfig,url:string,method:string,body?:string){
 try{
 const response=await fetch(url,{method,redirect:'manual',signal:AbortSignal.timeout(60000),headers:{Authorization:'Basic '+Buffer.from(settings.username+':'+settings.password).toString('base64'),...(method==='PROPFIND'?{Depth:'0','Content-Type':'application/xml; charset=utf-8'}:method==='PUT'?{'Content-Type':'application/json; charset=utf-8','If-None-Match':'*'}:{})},body})
 await response.body?.cancel()
 if(method==='MKCOL'&&response.status===405)return
 if(!response.ok)fail(502,response.status===401||response.status===403?'WebDAV 认证失败或无访问权限':response.status===404||response.status===409?'WebDAV 目标路径不可用（HTTP '+response.status+'），请检查服务器地址、备份目录和写入权限':response.status>=300&&response.status<400?'WebDAV 地址发生跳转，请填写最终目录地址':'WebDAV 请求失败（HTTP '+response.status+'）')
 }catch(error){if(error instanceof AppError)throw error;fail(502,'WebDAV 连接失败或超时，请检查服务器地址及网络')}
}
function configured(store:Store){const settings=config(store);if(!settings.url||!settings.password)fail(400,'请先保存 WebDAV 配置');return settings}
export async function testWebdav(store:Store){const settings=configured(store);await request(settings,settings.url,'PROPFIND','<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>');return {ok:true}}
export async function ensureWebdavDirectory(store:Store){const settings=configured(store);let target=settings.url;for(const part of settings.directory.split('/').filter(Boolean)){target=new URL(encodeURIComponent(part)+'/',target).href;await request(settings,target,'MKCOL')}return target}
export async function backupWebdav(store:Store){if(store.maintenance)fail(503,'系统正在恢复数据，请稍候');const snapshot=JSON.stringify(createBackup(store)),settings=configured(store),target=await ensureWebdavDirectory(store),filename='qiye-backup-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8)+'.json';await request(settings,new URL(filename,target).href,'PUT',snapshot);return {ok:true,filename}}

export async function runScheduledWebdav(store:Store,now=Date.now(),upload=backupWebdav){
 if(store.maintenance)return
 const revision=store.revision
 const settings=config(store)
 if(!settings.autoEnabled||!settings.url||!settings.password)return
 // 每个周期固定在北京时间01:00；停机后仅补最近一个周期。
 const dayMs=86400000,local=new Date(now+8*3600000).toISOString()
 if(local.slice(11,16)<'01:00')return
 const todayAtOne=Math.floor((now+8*3600000)/dayMs)*dayMs-7*3600000
 const first=settings.firstBackupAt||todayAtOne
 if(now<first)return
 const slot=Math.floor((now-first)/(settings.backupDays*dayMs))
 const scheduled=first+slot*settings.backupDays*dayMs,day=new Date(scheduled+8*3600000).toISOString().slice(0,10)
 const claimed=store.run(`INSERT INTO webdav_runs(day,started_at,status,attempts,filename,error) VALUES(?,?,'running',1,'','')
 ON CONFLICT(day) DO UPDATE SET started_at=excluded.started_at,status='running',attempts=webdav_runs.attempts+1,error=''
 WHERE webdav_runs.status!='completed' AND webdav_runs.attempts<3 AND webdav_runs.started_at<=?`,day,now,now-5*60000)
 if(!claimed.changes)return
 try{const result=await upload(store);if(store.maintenance||store.revision!==revision)return;store.run("UPDATE webdav_runs SET status='completed',filename=?,error='' WHERE day=?",result.filename,day)}
 catch(error){if(store.maintenance||store.revision!==revision)return;store.run("UPDATE webdav_runs SET status='failed',error=? WHERE day=?",error instanceof AppError?error.message:'自动备份失败，请检查 WebDAV 配置和网络',day)}
}
