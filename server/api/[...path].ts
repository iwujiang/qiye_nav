import {createBackup,webdavSettings,saveWebdav,testWebdav,backupWebdav} from '../core/webdav.ts'
import { iconJob } from '../core/icon-jobs.ts'
import { defineEventHandler, getQuery, getCookie, setCookie, deleteCookie, getRequestURL, getHeader, getRequestIP, setHeader, createError } from 'h3'
import { getStore, AppError, fail } from '../core/store.ts'
import { metadata } from '../core/metadata.ts'
import { importBookmarks, exportBookmarks } from '../core/bookmarks.ts'
const attempts=new Map<string,{count:number;until:number}>()
import {BACKUP_MAX_BYTES,REQUEST_MAX_BYTES} from '../../shared/limits.ts'
import { readLimitedBody } from '../core/request-body.ts'
import { validateBackup } from '../core/backup.ts'
import { previewRestore, startRestore, restoreStatus, restoreImmediately } from '../core/restore-tasks.ts'
import { listLinks, reorderPins, moveLink } from '../core/link-queries.ts'
export default defineEventHandler(async event=>{
 try {
 const store=getStore(),path=getRequestURL(event).pathname.replace(/^\/api\//,''),method=event.method
 if(method!=='GET'){const origin=getHeader(event,'origin');if(origin&&origin!==getRequestURL(event).origin)fail(403,'请求来源无效');const length=Number(getHeader(event,'content-length')||0);if(length>65*1024*1024)fail(413,'请求过大')}
 if(path==='restore/status'&&method==='GET')return {task:restoreStatus(store,getCookie(event,'qiye_restore'))}
 if(store.maintenance)fail(503,'系统正在恢复数据，请稍候')
 store.maybeCleanup();const token=getCookie(event,'qiye_session'),actor=store.resolveSession(token)
 const cookie=(value:string)=>setCookie(event,'qiye_session',value,{httpOnly:true,sameSite:'lax',secure:getRequestURL(event).protocol==='https:',path:'/',maxAge:30*86400})
 if(path==='bootstrap'&&method==='GET')return {unreadCount:actor?store.all('SELECT data FROM notices WHERE user_id=?',actor.id).filter(x=>!JSON.parse(x.data).read).length:0,user:actor,setupRequired:!store.users().length,settings:store.settings(),preferences:store.preferences(actor?.id)}
 if(path==='auth/logout'&&method==='POST'){if(token)store.logout(token);deleteCookie(event,'qiye_session',{path:'/'});return {ok:true}}
 if(['auth/login','auth/register','setup'].includes(path)&&method==='POST'){
 const key=(getRequestIP(event)||'local')+':'+path,previous=attempts.get(key);if(previous&&previous.until>Date.now()&&previous.count>=12)fail(429,'尝试过于频繁，请稍后再试');attempts.set(key,{count:previous&&previous.until>Date.now()?previous.count+1:1,until:previous&&previous.until>Date.now()?previous.until:Date.now()+15*60000});if(attempts.size>5000)for(const [k,v]of attempts)if(v.until<Date.now())attempts.delete(k)
 const body=await readLimitedBody(event)||{};let user;if(path==='setup')user=store.setup(body.username,body.password);else if(path==='auth/register')user=store.register(body);else user=store.login(String(body.username||''),String(body.password||''));attempts.delete(key);if(token)store.logout(token);cookie(store.session(user));return {user}
 }
 if(path==='snapshot'&&method==='GET'){const admin=getRequestURL(event).searchParams.get('scope')==='admin';if(actor?.mustChangePassword)fail(403,'请先修改临时密码');return store.snapshot(actor,admin,getRequestURL(event).searchParams.get('summary')==='true')}
 if(!actor)fail(401,'请先登录');if(actor.mustChangePassword&&path!=='auth/password')fail(403,'请先修改临时密码')
 const body=method==='GET'?{}:await readLimitedBody(event,path==='admin/restore/preview'?BACKUP_MAX_BYTES:REQUEST_MAX_BYTES)||{}
 if(store.maintenance)fail(503,'系统正在恢复数据，请稍候')
 if(path==='auth/profile'&&method==='POST')return store.saveProfile(actor,body)
 if(path==='auth/password'&&method==='POST'){store.password(actor,body);deleteCookie(event,'qiye_session',{path:'/'});return {ok:true}}
 if(path==='metadata'&&method==='POST')return await metadata(body.url)
 if(path==='categories'&&method==='POST')return store.saveCategory(actor,body)
 if(path==='categories/delete-preview'&&method==='POST')return store.categoryDeletePreview(actor,body.id)
 if(path==='categories/delete'&&method==='POST')return store.deleteCategory(actor,body.id)
 if(path==='categories/trash-preview'&&method==='POST')return store.categoryTrashPreview(actor,body.id,body.action)
 if(path==='categories/trash-action'&&method==='POST')return store.categoryTrashAction(actor,body.id,body.action)
 if(path==='links/list'&&method==='GET')return listLinks(store,actor,getQuery(event))
 if(path==='links/pins/reorder'&&method==='POST')return reorderPins(store,actor,body.ids)
 if(path==='links/reorder/move'&&method==='POST')return moveLink(store,actor,body.id,body.targetId,body.scope==='admin')
 if(path==='links'&&method==='POST')return store.saveLink(actor,body)
 if(path==='links/action'&&method==='POST'){store.linkAction(actor,body);return {ok:true}}
 if(path==='links/trash/clear'&&method==='POST'){if(body.scope!=='personal'&&body.scope!=='admin')fail(400,'无效的清理范围');return store.clearTrash(actor,body.scope==='admin')}
 if(path==='links/icon-job'&&['GET','POST'].includes(method))return iconJob(store,actor,false,method==='POST')
 if(path==='links/reset'&&method==='POST')return store.resetPriority(actor,body.categoryId,!!body.personal)
 if(path==='links/batch'&&method==='POST')return store.transaction(()=>{const ids=[...new Set<string>(body.ids||[])];if(!ids.length||ids.length>500)fail(400,'请选择1至500条链接');for(const id of ids){const x=store.links().find(x=>x.id===id);if(!x||x.deletedAt)fail(404,'链接不存在');if(body.action==='delete')store.linkAction(actor,{id,action:'delete'});else if(['move','tags','public','private'].includes(body.action)){store.saveLink(actor,{...x,...(body.action==='move'?{categoryId:body.categoryId,public:store.categories().find(c=>c.id===body.categoryId)?.ownerId?false:x.public}:body.action==='tags'?{tags:body.tags}:{public:body.action==='public'}),confirmDuplicate:true})}else fail(400,'无效批量操作')}return {count:ids.length}})
 if(path==='links/reorder'&&method==='POST')return store.transaction(()=>{const ids=body.ids as string[];if(!Array.isArray(ids)||!ids.length)fail(400,'无效排序');const links=ids.map(id=>store.links().find(x=>x.id===id));if(links.some(x=>!x||x.deletedAt))fail(400,'链接不存在');const items=links as NonNullable<typeof links[number]>[];if(new Set(items.map(x=>x.categoryId)).size!==1||new Set(items.map(x=>x.public)).size!==1)fail(400,'只能在同分类同可见性组内排序');if(actor.role!=='admin'&&items.some(x=>x.ownerId!==actor.id||x.public))fail(403,'不能调整公共排序');items.forEach((x,i)=>{x.priority=100+i;store.writeLink(x)});return {ok:true}})
 if(path==='tags'&&method==='POST')return store.saveTag(actor,body)
 if(path==='tags/delete'&&method==='POST'){store.deleteTag(actor,body.id);return {ok:true}}
 if(path==='preferences'&&method==='POST')return store.savePreferences(actor,body)
 if(path==='notices'&&method==='GET')return store.all('SELECT data FROM notices WHERE user_id=?',actor.id).map(x=>JSON.parse(x.data)).sort((a,b)=>b.createdAt-a.createdAt)
 if(path==='notices/read'&&method==='POST'){for(const x of store.all('SELECT * FROM notices WHERE user_id=?',actor.id)){const data=JSON.parse(x.data);if(!body.id||data.id===body.id){data.read=true;store.run('UPDATE notices SET data=? WHERE id=?',JSON.stringify(data),x.id)}}return {ok:true}}
 if(path==='bookmarks/import'&&method==='POST')return importBookmarks(store,actor,body)
 if(path==='bookmarks/export'&&method==='GET'){setHeader(event,'Content-Type','text/html; charset=utf-8');setHeader(event,'Content-Disposition','attachment; filename="qiye-bookmarks.html"');return exportBookmarks(store,actor)}
 if(!path.startsWith('admin/'))fail(404,'接口不存在');store.requireAdmin(actor)
 if(path==='admin/icon-job'&&['GET','POST'].includes(method))return iconJob(store,actor,true,method==='POST')
 if(path==='admin/settings'&&method==='POST')return store.saveSettings(actor,body)
 if(path==='admin/users'&&method==='GET')return store.users()
 if(path==='admin/users'&&method==='POST')return store.adminUser(actor,body)
 if(path==='admin/invites'&&method==='GET')return store.all('SELECT i.id,i.code,i.expires,i.revoked,u.username AS usedBy FROM invites i LEFT JOIN users u ON i.used_by=u.id ORDER BY i.expires DESC')
 if(path==='admin/invites'&&method==='POST'){if(body.action==='revoke'){store.run('UPDATE invites SET revoked=1 WHERE id=?',body.id);return {ok:true}}return {codes:store.createInvites(actor,Number(body.count||1),Number(body.days||7))}}
 if(path==='admin/webdav'&&method==='GET')return webdavSettings(store)
 if(path==='admin/webdav'&&method==='POST')return saveWebdav(store,body)
 if(path==='admin/webdav/test'&&method==='POST')return await testWebdav(store)
 if(path==='admin/webdav/backup'&&method==='POST')return await backupWebdav(store)
 if(path==='admin/backup'&&method==='GET'){setHeader(event,'Content-Disposition','attachment; filename="qiye-backup.json"');return createBackup(store)}
 if(path==='admin/restore/preview'&&method==='POST'){
  const result=await previewRestore(store,actor,body)
  setCookie(event,'qiye_restore',result.token,{httpOnly:true,sameSite:'strict',secure:getRequestURL(event).protocol==='https:',path:'/',maxAge:86400})
  return {id:result.id,counts:result.counts}
 }
 if(path==='admin/restore/start'&&method==='POST')return startRestore(store,actor,body.id,getCookie(event,'qiye_restore'))
 if(path==='admin/restore'&&method==='POST'){
  if(body.confirm!==true){const backup=await validateBackup(body.backup);return {counts:Object.fromEntries(Object.entries(backup.tables).map(([t,rows])=>[t,rows.length]))}}
  const result=await restoreImmediately(store,actor,body.backup);deleteCookie(event,'qiye_session',{path:'/'});return result
 }
 fail(404,'接口不存在')
 }catch(e){if(e instanceof AppError)throw createError({statusCode:e.statusCode,statusMessage:'Request failed',message:e.message,data:e.data});console.error('[qiye]',e);throw createError({statusCode:500,statusMessage:'Server error',message:'操作失败，请重试'})}
})
