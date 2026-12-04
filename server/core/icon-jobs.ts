import {Store,fail} from './store.ts'
import type {User} from '../../shared/types.ts'
import {refreshIcons} from './icons.ts'
import {websiteIcon} from './metadata.ts'
export interface IconJob {ids:string[];day:string;status:'running'|'completed'|'failed';processed:number;updated:number;kept:number}
const running=new WeakMap<Store,Set<string>>()
export const iconDay=(time=Date.now())=>new Date(time+8*3600000).toISOString().slice(0,10)
function read(store:Store,user:User,scope:string):IconJob|null{const row=store.one('SELECT data FROM icon_jobs WHERE user_id=? AND scope=?',user.id,scope);return row?JSON.parse(row.data):null}
function save(store:Store,user:User,scope:string,job:IconJob){store.run('INSERT OR REPLACE INTO icon_jobs(user_id,scope,data) VALUES(?,?,?)',user.id,scope,JSON.stringify(job))}
function launch(store:Store,user:User,scope:string,job:IconJob,fetchIcon=websiteIcon){let active=running.get(store);if(!active){active=new Set();running.set(store,active)}const key=user.id+':'+scope;if(active.has(key)||job.status!=='running')return;active.add(key)
 const revision=store.revision
 void (async()=>{try{while(job.processed<job.ids.length){if(store.maintenance||store.revision!==revision)return;const actor=store.users().find(x=>x.id===user.id);if(!actor||actor.disabled||actor.mustChangePassword)throw Error('账号不可用');const ids=job.ids.slice(job.processed,job.processed+5);const result=await refreshIcons(store,actor,ids,fetchIcon,scope==='personal');if(store.maintenance||store.revision!==revision)return;job.updated+=result.updated;job.kept+=result.kept;job.processed+=ids.length;save(store,user,scope,job)}job.status='completed';save(store,user,scope,job)}catch{if(!store.maintenance&&store.revision===revision){job.status='failed';save(store,user,scope,job)}}finally{active!.delete(key)}})()
}
export function iconJob(store:Store,user:User,admin:boolean,start=false,fetchIcon=websiteIcon,time=Date.now()){
 if(admin)store.requireAdmin(user);const scope=admin?'admin':'personal',day=iconDay(time)
 let job=read(store,user,scope)
 if(start){job=store.transaction(()=>{const previous=read(store,user,scope);if(previous?.status==='running')return previous;if(user.role!=='admin'&&previous?.day===day)fail(429,'今天已操作过批量更新图标，请明天再试');const ids=store.links().filter(x=>!x.deletedAt&&(admin||x.ownerId===user.id)).map(x=>x.id);if(!ids.length)fail(400,'暂无可更新的链接');const next:IconJob={ids,day,status:'running',processed:0,updated:0,kept:0};save(store,user,scope,next);return next})}
 if(job)launch(store,user,scope,job,fetchIcon)
 return {job:job?{status:job.status,processed:job.processed,total:job.ids.length,updated:job.updated,kept:job.kept}:null,canStart:user.role==='admin'||job?.day!==day}
}
