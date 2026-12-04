import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Store, AppError, compareLinks, validUrl } from '../server/core/store.ts'
import { parseBookmarks, importBookmarks, exportBookmarks } from '../server/core/bookmarks.ts'
function fixture(){const store=new Store(':memory:'),admin=store.setup('admin','correct-password-123'),code=store.createInvites(admin,1,7)[0]!,user=store.register({username:'friend',password:'friend-password-123',invite:code}),other=store.createUser('another','another-password-123');const publicCategory=store.categories().find(x=>!x.ownerId)!;const privateCategory=store.saveCategory(user,{name:'我的私有',public:false,priority:100});return {store,admin,user,other,publicCategory,privateCategory,code}}
const input=(categoryId:string,extra:Record<string,any>={})=>({name:'测试',url:'https://example.com/'+crypto.randomUUID(),categoryId,public:false,priority:100,tags:[],icon:'preset:globe',...extra})

test('回收站全部清理隔离个人范围，全站清理仅限管理员且保留正常链接',()=>{const f=fixture();try{
 const own=f.store.saveLink(f.user,input(f.privateCategory.id)),other=f.store.saveLink(f.other,input(f.publicCategory.id)),normal=f.store.saveLink(f.user,input(f.privateCategory.id)),adminDeleted=f.store.saveLink(f.admin,input(f.publicCategory.id))
 for(const x of [own,other,adminDeleted])f.store.linkAction(f.admin,{id:x.id,action:'delete'})
 assert.throws(()=>f.store.clearTrash(f.user,true),AppError)
 assert(f.store.links().some(x=>x.id===own.id))
 assert.equal(f.store.clearTrash(f.admin).count,1)
 assert(f.store.links().some(x=>x.id===other.id))
 assert.equal(f.store.clearTrash(f.user).count,1)
 assert(!f.store.links().some(x=>x.id===own.id))
 assert(f.store.links().some(x=>x.id===other.id))
 assert.equal(f.store.clearTrash(f.admin,true).count,1)
 assert(f.store.links().some(x=>x.id===normal.id))
 assert.equal(f.store.clearTrash(f.admin,true).count,0)
}finally{f.store.db.close()}})
test('邀请码仅使用一次、会话禁用失效与临时改密',()=>{const f=fixture();try{assert.throws(()=>f.store.register({username:'newuser',password:'password-123',invite:f.code}),AppError);const token=f.store.session(f.user);assert.equal(f.store.resolveSession(token)?.id,f.user.id);f.store.adminUser(f.admin,{id:f.user.id,disabled:true});assert.equal(f.store.resolveSession(token),null);f.store.adminUser(f.admin,{id:f.user.id,disabled:false});const result=f.store.adminUser(f.admin,{id:f.user.id,action:'reset'});assert.equal(f.store.login('friend',result.password!).mustChangePassword,true)}finally{f.store.db.close()}})
test('私有数据隔离：游客、另一用户、管理员',()=>{const f=fixture();try{const x=f.store.saveLink(f.user,input(f.publicCategory.id));assert(!f.store.snapshot(null).links.some(l=>l.id===x.id));assert(!f.store.snapshot(f.other).links.some(l=>l.id===x.id));assert(f.store.snapshot(f.user).links.some(l=>l.id===x.id));assert(f.store.snapshot(f.admin,true).links.some(l=>l.id===x.id));assert.throws(()=>f.store.snapshot(f.user,true),AppError)}finally{f.store.db.close()}})
test('普通投稿先展示后审核，撤回保留个人记录，管理员编辑免审核',()=>{const f=fixture();try{let x=f.store.saveLink(f.user,input(f.publicCategory.id,{public:true}));assert.equal(x.status,'pending');assert(f.store.actualPublic(x));f.store.linkAction(f.admin,{id:x.id,action:'reject',reason:'请完善描述'});x=f.store.links().find(l=>l.id===x.id)!;assert.equal(x.status,'rejected');assert(!f.store.actualPublic(x));assert(f.store.snapshot(f.user).links.some(l=>l.id===x.id));assert.equal(f.store.all('SELECT * FROM notices WHERE user_id=?',f.user.id).length,1);x=f.store.saveLink(f.admin,{...x,description:'补充',confirmDuplicate:true});assert.equal(x.status,'approved');assert.equal(x.reason,'')}finally{f.store.db.close()}})
test('不能修改他人链接，私有分类不能公开或跨所有者挂载',()=>{const f=fixture();try{const x=f.store.saveLink(f.user,input(f.privateCategory.id));assert.throws(()=>f.store.saveLink(f.other,{...x,name:'越权'}),AppError);assert.throws(()=>f.store.saveLink(f.user,input(f.privateCategory.id,{public:true})),AppError);assert.throws(()=>f.store.saveCategory(f.user,{name:'跨归属',parentId:f.publicCategory.id,public:false}),AppError)}finally{f.store.db.close()}})
test('重复网址必须确认，查重不泄露他人私有',()=>{const f=fixture();try{const x=f.store.saveLink(f.user,input(f.publicCategory.id));assert.doesNotThrow(()=>f.store.saveLink(f.other,input(f.publicCategory.id,{url:x.url})));assert.throws(()=>f.store.saveLink(f.user,input(f.publicCategory.id,{url:x.url})),AppError);assert.doesNotThrow(()=>f.store.saveLink(f.user,input(f.publicCategory.id,{url:x.url,confirmDuplicate:true})))}finally{f.store.db.close()}})
test('个人标签删除/改名只修改本人的关联，管理员使用所有者标签',()=>{const f=fixture();try{const a=f.store.saveTag(f.user,{name:'同名'}),b=f.store.saveTag(f.other,{name:'同名'});f.store.saveLink(f.user,input(f.publicCategory.id,{tags:['同名']}));const x=f.store.saveLink(f.other,input(f.publicCategory.id,{tags:['同名']}));f.store.deleteTag(f.user,a.id);assert.equal(f.store.links().find(l=>l.id===x.id)!.tags[0],'同名');assert.equal(f.store.tags(f.other.id)[0]!.id,b.id);assert.throws(()=>f.store.saveLink(f.admin,{...x,tags:['管理员随意输入']}),AppError)}finally{f.store.db.close()}})
test('分类层数降低保留旧树，移动检查子树，改名不破坏关联',()=>{const f=fixture();try{const child=f.store.saveCategory(f.user,{name:'二级',parentId:f.privateCategory.id}),leaf=f.store.saveCategory(f.user,{name:'三级',parentId:child.id});const x=f.store.saveLink(f.user,input(leaf.id));f.store.saveSettings(f.admin,{...f.store.settings(),maxDepth:2});assert.equal(f.store.depth(leaf.id),3);assert.throws(()=>f.store.saveCategory(f.user,{name:'新三级',parentId:child.id}),AppError);f.store.saveCategory(f.user,{...child,name:'改名'});assert.equal(f.store.links().find(l=>l.id===x.id)!.categoryId,leaf.id);assert.throws(()=>f.store.saveCategory(f.user,{...f.privateCategory,parentId:leaf.id}),AppError)}finally{f.store.db.close()}})
test('删除分类树提示完整数量，移入回收站并可恢复，权限和彻底清理有效',()=>{const f=fixture();try{
 const root=f.privateCategory,child=f.store.saveCategory(f.user,{name:'子分类',parentId:root.id}),leaf=f.store.saveCategory(f.user,{name:'孙分类',parentId:child.id})
 const x=f.store.saveLink(f.user,input(root.id)),y=f.store.saveLink(f.user,input(leaf.id)),old=f.store.saveLink(f.user,input(child.id))
 f.store.writeLink({...old,deletedAt:Date.now()-10000})
 assert.deepEqual(f.store.categoryDeletePreview(f.user,root.id),{subcategories:2,links:3})
 assert.throws(()=>f.store.deleteCategory(f.other,root.id),AppError)
 f.store.deleteCategory(f.user,root.id)
 assert(!f.store.categories().some(c=>c.id===root.id||c.id===leaf.id))
 assert.equal(f.store.snapshot(f.user).trashedCategories.length,3)
 assert.equal(f.store.snapshot(f.other).trashedCategories.length,0)
 assert(f.store.links().find(l=>l.id===y.id)!.deletedAt)
 assert.throws(()=>f.store.linkAction(f.user,{id:x.id,action:'restore'}),AppError)
 assert.throws(()=>f.store.categoryTrashAction(f.user,leaf.id,'restore'),AppError)
 f.store.categoryTrashAction(f.user,root.id,'restore')
 assert(f.store.categories().some(c=>c.id===leaf.id))
 assert.equal(f.store.links().find(l=>l.id===x.id)!.deletedAt,null)
 assert(f.store.links().find(l=>l.id===old.id)!.deletedAt)
 f.store.deleteCategory(f.user,root.id);f.store.categoryTrashAction(f.user,root.id,'purge')
 assert(!f.store.categories(true).some(c=>c.id===root.id||c.id===leaf.id))
 assert(!f.store.links().some(l=>[x.id,y.id,old.id].includes(l.id)))
}finally{f.store.db.close()}})

test('空分类删除后也进入回收站，全部清理和30天到期清理分类树',()=>{const f=fixture();try{
 const child=f.store.saveCategory(f.user,{name:'子分类',parentId:f.privateCategory.id})
 f.store.deleteCategory(f.user,f.privateCategory.id)
 assert.equal(f.store.clearTrash(f.user).categories,2)
 const root=f.store.saveCategory(f.user,{name:'过期分类'}),nested=f.store.saveCategory(f.user,{name:'过期子分类',parentId:root.id})
 const link=f.store.saveLink(f.user,input(nested.id));f.store.deleteCategory(f.user,root.id)
 const expired=Date.now()-31*86400000;f.store.run('UPDATE categories SET deleted_at=? WHERE id IN (?,?)',expired,root.id,nested.id);f.store.writeLink({...link,deletedAt:expired})
 f.store.cleanup();assert(!f.store.categories(true).some(c=>c.id===root.id||c.id===nested.id))
}finally{f.store.db.close()}})

test('普通用户不能抢公共排序；按分类重置保持顺序且从100递增',()=>{const f=fixture();try{const publicLink=f.store.saveLink(f.user,input(f.publicCategory.id,{public:true,priority:-999}));assert(publicLink.priority>=100);const a=f.store.saveLink(f.user,input(f.privateCategory.id,{priority:1.5})),b=f.store.saveLink(f.user,input(f.privateCategory.id,{priority:9}));f.store.resetPriority(f.user);const links=f.store.links();assert.equal(links.find(x=>x.id===a.id)!.priority,100);assert.equal(links.find(x=>x.id===b.id)!.priority,101);assert.equal(links.find(x=>x.id===publicLink.id)!.priority,publicLink.priority)}finally{f.store.db.close()}})
test('回收站本人可见，他人和游客不可见；恢复与30天清理',()=>{const f=fixture();try{const x=f.store.saveLink(f.user,input(f.publicCategory.id,{public:true}));f.store.linkAction(f.user,{id:x.id,action:'delete'});assert(f.store.snapshot(f.user).links.some(l=>l.id===x.id&&l.deletedAt));assert(!f.store.snapshot(null).links.some(l=>l.id===x.id));f.store.linkAction(f.user,{id:x.id,action:'restore'});assert(f.store.actualPublic(f.store.links().find(l=>l.id===x.id)!));f.store.writeLink({...x,deletedAt:Date.now()-31*86400000});f.store.cleanup();assert(!f.store.links().some(l=>l.id===x.id))}finally{f.store.db.close()}})
test('个人偏好独立，不影响他人',()=>{const f=fixture();try{f.store.savePreferences(f.user,{theme:'warm',primary:'#7C5CFC',card:'poster',engine:'bing'});assert.equal(f.store.preferences(f.user.id).card,'poster');assert.equal(f.store.preferences(f.other.id).primary,'#2F6B3B')}finally{f.store.db.close()}})
const html='<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><DT><H3>一</H3><DL><DT><H3>二</H3><DL><DT><H3>三</H3><DL><DT><H3>四</H3><DL><DT><A HREF="https://book.example.com">书签</A></DT></DL></DT></DL></DT></DL></DT></DL></DT></DL>'
test('HTML书签解析与压平预览确认，无确认不写入',()=>{const f=fixture();try{assert.equal(parseBookmarks(html)[0]!.path.length,4);const before=f.store.links().length;const preview=importBookmarks(f.store,f.user,{html,preview:true}) as any;assert.equal(preview.flattened.length,1);assert.equal(f.store.links().length,before);assert.throws(()=>importBookmarks(f.store,f.user,{html}),AppError);const result=importBookmarks(f.store,f.user,{html,confirmFlatten:true,duplicates:'skip'}) as any;assert.equal(result.count,1);assert.equal(f.store.links().filter(x=>x.ownerId===f.user.id)[0]!.public,false);const exported=exportBookmarks(f.store,f.user);assert.equal(parseBookmarks(exported).length,1)}finally{f.store.db.close()}})
test('允许应用协议，拒绝脚本和本地文件协议',()=>{assert(validUrl('obsidian://open?vault=test'));assert(validUrl('mailto:test@example.com'));assert(!validUrl('javascript:alert(1)'));assert(!validUrl('file:///etc/passwd'))})

test('兼容浏览器省略DT结束标签，分类后根链接不误入子目录',()=>{const entries=parseBookmarks('<DL><p><DT><H3>Folder</H3><DL><p><DT><A HREF="https://a.example">A</A><DT><A HREF="https://b.example">B</A></DL><p><DT><A HREF="https://root.example">Root</A></DL><p>');assert.deepEqual(entries.map(x=>x.path),[['Folder'],['Folder'],['导入书签']])})

test('昵称保存到当前账号并在会话中返回，允许清空且校验长度',()=>{const store=new Store(':memory:');try{const user=store.createUser('nickname_user','password1234'),other=store.createUser('nickname_other','password1234');const token=store.session(user);const updated=store.saveProfile(user,{nickname:'  小栖  '});assert.equal(updated.nickname,'小栖');assert.equal(updated.username,'nickname_user');assert.equal(store.resolveSession(token)?.nickname,'小栖');assert.equal(store.users().find(x=>x.id===other.id)?.nickname,'');assert.throws(()=>store.saveProfile(user,{nickname:'a'.repeat(33)}),AppError);assert.throws(()=>store.saveProfile(user,{nickname:123}),AppError);assert.equal(store.resolveSession(token)?.nickname,'小栖');assert.equal(store.saveProfile(user,{nickname:'  '}).nickname,'')}finally{store.db.close()}})
