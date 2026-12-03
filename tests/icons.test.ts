import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Store} from '../server/core/store.ts'
import {refreshIcons} from '../server/core/icons.ts'
test('批量更新成功图标，失败与无图标保留原值，不修改其他字段',async()=>{
 const store=new Store(':memory:');try{
 const admin=store.setup('admin','correct-password-123');const targets=store.links();assert.equal(targets.length,3)
 const before=targets.map(x=>({...x}));const result=await refreshIcons(store,admin,targets.map(x=>x.id),async url=>{if(url===targets[1]!.url)throw Error('missing');return url===targets[0]!.url?'https://example.com/new.ico':''})
 assert.deepEqual(result,{updated:1,kept:2});for(let i=0;i<before.length;i++){const current=store.links().find(x=>x.id===before[i]!.id)!;if(i===0){assert.equal(current.icon,'https://example.com/new.ico');assert.deepEqual({...current,icon:before[i]!.icon,updatedAt:before[i]!.updatedAt},before[i])}else assert.deepEqual(current,before[i])}
 }finally{store.db.close()}
})
test('仅管理员可更新，跳过回收站并保留抓取期间修改的字段',async()=>{
 const store=new Store(':memory:');try{const admin=store.setup('admin','correct-password-123');const user=store.createUser('friend','friend-password-123');const targets=store.links();let calls=0
 await assert.rejects(refreshIcons(store,user,[targets[0]!.id],async()=>{calls++;return ''}));assert.equal(calls,0)
 store.linkAction(admin,{id:targets[1]!.id,action:'delete'});
 const result=await refreshIcons(store,admin,targets.slice(0,2).map(x=>x.id),async()=>{calls++;const current=store.links().find(x=>x.id===targets[0]!.id)!;store.writeLink({...current,description:'最新描述'});return 'https://example.com/new.ico'})
 assert.deepEqual(result,{updated:1,kept:1});assert.equal(calls,1);assert.equal(store.links().find(x=>x.id===targets[0]!.id)!.description,'最新描述')
 await assert.rejects(refreshIcons(store,admin,Array(6).fill(targets[0]!.id)))
 }finally{store.db.close()}
})

test('个人空间批量更新自己的图标，拒绝他人链接且不改变审核状态',async()=>{
 const store=new Store(':memory:');try{const admin=store.setup('admin','correct-password-123');const user=store.createUser('friend','friend-password-123');const category=store.categories().find(c=>!c.ownerId)!;
 const own=store.saveLink(user,{name:'个人网站',url:'https://example.com',categoryId:category.id,public:true,tags:[],icon:'preset:globe'});assert.equal(own.status,'pending');
 const result=await refreshIcons(store,user,[own.id],async()=> 'https://example.com/new.ico',true);assert.deepEqual(result,{updated:1,kept:0});const current=store.links().find(x=>x.id===own.id)!;assert.equal(current.icon,'https://example.com/new.ico');assert.equal(current.status,'pending');
 const other=store.links().find(x=>x.ownerId===admin.id)!;let calls=0;await assert.rejects(refreshIcons(store,user,[own.id,other.id],async()=>{calls++;return 'https://example.com/other.ico'},true));assert.equal(calls,0);assert.equal(store.links().find(x=>x.id===other.id)!.icon,other.icon)
 }finally{store.db.close()}
})

test('空图标在获取失败或无结果时补全默认URL，已有图标及非网页链接不覆盖',async()=>{const store=new Store(':memory:');try{const admin=store.setup('admin','correct-password-123');const c=store.categories()[0]!;const make=(url:string,icon='')=>store.saveLink(admin,{name:'网站',url,categoryId:c.id,public:false,tags:[],icon});const a=make('https://example.com/path'),b=make('https://other.example/path'),existing=make('https://old.example','https://old.example/icon.png'),app=make('obsidian://open');const result=await refreshIcons(store,admin,[a.id,b.id,existing.id,app.id],async url=>{if(url===a.url)throw Error('获取失败');return ''});assert.deepEqual(result,{updated:2,kept:2});assert.equal(store.links().find(x=>x.id===a.id)!.icon,'https://example.com/favicon.ico');assert.equal(store.links().find(x=>x.id===b.id)!.icon,'https://other.example/favicon.ico');assert.equal(store.links().find(x=>x.id===existing.id)!.icon,existing.icon);assert.equal(store.links().find(x=>x.id===app.id)!.icon,'')}finally{store.db.close()}})
