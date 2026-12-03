import {test} from 'node:test'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {unlinkSync,existsSync} from 'node:fs'
import {createApp,toWebHandler} from 'h3'
const path=resolve('.data','api-test-'+randomUUID()+'.sqlite');process.env.QIYE_DB_PATH=path
const handler=(await import('../server/api/[...path].ts')).default
const web=toWebHandler(createApp().use(handler))
async function request(route:string,body?:unknown,cookie='',origin?:string){const response=await web(new Request('http://localhost/api/'+route,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(cookie?{cookie}:{}),...(origin?{origin}:{})},body:body===undefined?undefined:JSON.stringify(body)}));const text=await response.text();let data:any;try{data=JSON.parse(text)}catch{data=text}return {response,data,cookie:response.headers.get('set-cookie')?.split(';')[0]||''}}
test('真实API处理器：初始化、会话、邀请、隔离、批量原子性与备份恢复',async()=>{const {getStore}=await import('../server/core/store.ts');try{
let result=await request('bootstrap');assert.equal(result.data.setupRequired,true)
result=await request('setup',{username:'admin',password:'integration-password-123'});assert.equal(result.response.status,200);const admin=result.cookie;assert(admin.startsWith('qiye_session='));assert(result.response.headers.get('set-cookie')?.includes('HttpOnly'))
assert.equal((await request('setup',{username:'other',password:'password-long-123'})).response.status,403)
assert.equal((await request('admin/users',undefined,admin)).data.length,1)
assert.equal((await request('categories',{name:'evil'},admin,'https://evil.example')).response.status,403)
const codes=(await request('admin/invites',{count:1,days:7},admin)).data.codes
result=await request('auth/register',{username:'friend',password:'friend-password-123',invite:codes[0]});assert.equal(result.response.status,200);const friend=result.cookie
const snapshot=(await request('snapshot',undefined,friend)).data,category=snapshot.categories.find((c:any)=>!c.ownerId)
result=await request('links',{name:'隐私测试',url:'https://private.example.com',categoryId:category.id,public:false,tags:[],icon:'preset:book'},friend);assert.equal(result.response.status,200);const privateLink=result.data
assert(!(await request('snapshot')).data.links.some((x:any)=>x.id===privateLink.id))
assert((await request('snapshot?scope=admin',undefined,admin)).data.links.some((x:any)=>x.id===privateLink.id))
assert.equal((await request('snapshot?scope=admin',undefined,friend)).response.status,403)
const before=(await request('snapshot',undefined,friend)).data.links.find((x:any)=>x.id===privateLink.id)
result=await request('links/batch',{ids:[privateLink.id,category.id],action:'delete'},friend);assert.equal(result.response.status,404)
assert.equal((await request('snapshot',undefined,friend)).data.links.find((x:any)=>x.id===privateLink.id).deletedAt,before.deletedAt)
assert.equal((await request('admin/webdav',undefined,friend)).response.status,403)
assert.equal((await request('admin/webdav/backup',{},friend)).response.status,403)
assert.equal((await request('admin/webdav/test',{},admin)).response.status,400)
const dav=await request('admin/webdav',{url:'https://dav.example.com/backups',username:'backup-user',password:'backup-secret'},admin)
assert.equal(dav.response.status,200);assert.equal(dav.data.hasPassword,true);assert.equal(dav.data.password,undefined)
assert.equal((await request('admin/webdav',undefined,admin)).data.password,undefined)
const backup=(await request('admin/backup',undefined,admin)).data;assert.equal(backup.format,'qiye-backup-v1');assert.equal(backup.tables.webdav_config,undefined);assert(!JSON.stringify(backup).includes('backup-secret'));for(const user of backup.tables.users)delete user.nickname
result=await request('admin/restore',{backup,confirm:false},admin);assert.equal(result.data.counts.users,2)
result=await request('admin/restore',{backup,confirm:true},admin);assert.equal(result.response.status,200)
assert.equal((await request('admin/users',undefined,admin)).response.status,401)
assert.equal((await request('auth/login',{username:'admin',password:'integration-password-123'})).response.status,200)
}finally{getStore().db.close();for(const file of [path,path+'-wal',path+'-shm'])if(existsSync(file))unlinkSync(file)}})
