import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Store} from '../server/core/store.ts'
import {iconJob,iconDay} from '../server/core/icon-jobs.ts'
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve))
test('持久化任务进度，重复请求不重复启动，用户按北京时间每日限一次',async()=>{
 const store=new Store(':memory:');try{const admin=store.setup('admin','correct-password-123');const user=store.createUser('friend','friend-password-123');const c=store.categories()[0]!;store.saveLink(user,{name:'网站',url:'https://example.com',categoryId:c.id,public:false,tags:[],icon:'preset:globe'});
 let release!:(icon:string)=>void,calls=0;const fetchIcon=async()=>{calls++;return await new Promise<string>(resolve=>{release=resolve})};const time=Date.parse('2026-12-03T15:59:00Z');
 const first=iconJob(store,user,false,true,fetchIcon,time);assert.equal(first.job!.status,'running');assert.equal(first.job!.total,1);assert.equal(first.canStart,false);assert.equal(iconJob(store,user,false,true,fetchIcon,time).job!.processed,0);assert.equal(calls,1);
 release('https://example.com/icon.ico');await tick();const restored=iconJob(store,user,false,false,fetchIcon,time);assert.equal(restored.job!.status,'completed');assert.equal(restored.job!.updated,1);assert.throws(()=>iconJob(store,user,false,true,fetchIcon,time),/今天已操作/);
 const next=iconJob(store,user,false,true,async()=>'',time+120000);assert.equal(next.job!.status,'running');await tick();assert.equal(iconDay(time),'2026-12-03');assert.equal(iconDay(time+120000),'2026-12-04');
 assert.throws(()=>iconJob(store,user,true),/管理员/);assert.equal(iconJob(store,admin,true,true,async()=>'',time).canStart,true);await tick();assert.equal(iconJob(store,admin,true,true,async()=>'',time).job!.status,'running');await tick();
 }finally{store.db.close()}
})
test('读取未完成的持久化任务时从保存的进度恢复',async()=>{const store=new Store(':memory:');try{const admin=store.setup('admin','correct-password-123');const ids=store.links().map(x=>x.id);store.run('INSERT INTO icon_jobs VALUES(?,?,?)',admin.id,'admin',JSON.stringify({ids,day:iconDay(),status:'running',processed:1,updated:1,kept:0}));let calls=0;iconJob(store,admin,true,false,async()=>{calls++;return ''});await tick();const state=iconJob(store,admin,true);assert.equal(calls,2);assert.equal(state.job!.processed,3);assert.equal(state.job!.status,'completed');assert.equal(state.job!.updated,1);assert.equal(state.job!.kept,2)}finally{store.db.close()}})
