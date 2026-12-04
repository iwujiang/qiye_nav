import { linkCounts } from './link-queries.ts'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto'
import type { Category, Link, User, Settings, Preferences, Tag } from '../../shared/types.ts'
import { AppError, fail } from './errors.ts'
export { AppError, fail } from './errors.ts'
import { validUrl, genericIcons, validateLinkFields, validatePreferences, validateSettings } from './validation.ts'
export { validUrl, genericIcons } from './validation.ts'
const id = () => randomUUID()
const now = () => Date.now()
const digest = (s: string) => createHash('sha256').update(s).digest('hex')
export function hashPassword(password: string) { const salt = randomBytes(16).toString('hex'); return salt + ':' + scryptSync(password, salt, 64).toString('hex') }
export function verifyPassword(password: string, hash: string) { try { const [salt, value] = hash.split(':'); const expected = Buffer.from(value!, 'hex'); const actual = scryptSync(password, salt!, 64); return expected.length === actual.length && timingSafeEqual(expected, actual) } catch { return false } }
function text(v: unknown, max = 500) { return String(v ?? '').trim().slice(0, max) }
const defaultSettings: Settings = { name: '栖页', tagline: '让好网站，有处可栖', maxDepth: 3, defaultTheme: 'clean', defaultEngine: 'local', engines: [{ id: 'bing', name: 'Bing', url: 'https://www.bing.com/search?q={query}', enabled: true }, { id: 'google', name: 'Google', url: 'https://www.google.com/search?q={query}', enabled: true }, { id: 'baidu', name: '百度', url: 'https://www.baidu.com/s?wd={query}', enabled: true }] }
export const defaultPreferences: Preferences = { theme: 'clean', primary: '#2F6B3B', card: 'bookmark', engine: 'local' }
type Row = Record<string, any>
export class Store {
 db: DatabaseSync
 private transactionDepth = 0
 maintenance = false
 revision = 0
 private lastCleanup = 0
 constructor(path = process.env.QIYE_DB_PATH || '.data/qiye.sqlite') {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true })
  this.db = new DatabaseSync(path); this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;')
  this.db.exec(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, hash TEXT NOT NULL, role TEXT NOT NULL, disabled INTEGER NOT NULL DEFAULT 0, must_change INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS categories(id TEXT PRIMARY KEY, name TEXT NOT NULL, parent_id TEXT REFERENCES categories(id), owner_id TEXT REFERENCES users(id), priority REAL NOT NULL);
CREATE TABLE IF NOT EXISTS links(id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id), category_id TEXT NOT NULL REFERENCES categories(id), data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS links_owner ON links(owner_id); CREATE INDEX IF NOT EXISTS links_category ON links(category_id);
CREATE TABLE IF NOT EXISTS tags(id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL, UNIQUE(owner_id,name));
CREATE TABLE IF NOT EXISTS invites(id TEXT PRIMARY KEY, hash TEXT UNIQUE NOT NULL, code TEXT NOT NULL, expires INTEGER NOT NULL, used_by TEXT REFERENCES users(id), revoked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS notices(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS preferences(user_id TEXT PRIMARY KEY REFERENCES users(id), data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS icon_jobs(user_id TEXT NOT NULL, scope TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(user_id,scope));
CREATE TABLE IF NOT EXISTS webdav_runs(day TEXT PRIMARY KEY, started_at INTEGER NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL, filename TEXT NOT NULL, error TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS webdav_config(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS restore_tasks(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,token_hash TEXT NOT NULL,status TEXT NOT NULL,backup TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);`)
  if (!this.all('PRAGMA table_info(users)').some(column => column.name === 'nickname')) this.db.exec("ALTER TABLE users ADD COLUMN nickname TEXT NOT NULL DEFAULT ''")
  if (!this.all('PRAGMA table_info(categories)').some(column => column.name === 'deleted_at')) this.db.exec('ALTER TABLE categories ADD COLUMN deleted_at INTEGER')
  if (!this.one('SELECT id FROM settings')) this.run('INSERT INTO settings VALUES(1,?)', JSON.stringify(defaultSettings))
  if (!this.all('PRAGMA table_info(categories)').some(column => column.name === 'deleted_batch')) this.db.exec('ALTER TABLE categories ADD COLUMN deleted_batch TEXT')
  this.db.exec("CREATE INDEX IF NOT EXISTS categories_deleted ON categories(deleted_at); CREATE INDEX IF NOT EXISTS links_deleted ON links(json_extract(data,'$.deletedAt')); CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires)")
  this.run("UPDATE restore_tasks SET status=json_set(status,'$.state','failed','$.stage','服务重启，恢复未完成，原数据已保留','$.error','请重新上传备份'),backup='' WHERE json_extract(status,'$.state')='running'")
  this.cleanup()
 }
 one(sql: string, ...p: any[]): Row | undefined { return this.db.prepare(sql).get(...p) as Row | undefined }
 all(sql: string, ...p: any[]): Row[] { return this.db.prepare(sql).all(...p) as Row[] }
 run(sql: string, ...p: any[]) { return this.db.prepare(sql).run(...p) }
 transaction<T>(fn: () => T): T { const nested=this.transactionDepth>0,label='qiye_sp_'+this.transactionDepth;this.db.exec(nested?'SAVEPOINT '+label:'BEGIN IMMEDIATE');this.transactionDepth++;try{const value=fn();this.db.exec(nested?'RELEASE SAVEPOINT '+label:'COMMIT');return value}catch(e){this.db.exec(nested?'ROLLBACK TO SAVEPOINT '+label:'ROLLBACK');if(nested)this.db.exec('RELEASE SAVEPOINT '+label);throw e}finally{this.transactionDepth--} }
 async exclusiveTransaction<T>(fn: () => Promise<T>): Promise<T> {
  if (this.maintenance || this.transactionDepth) fail(409, '已有数据任务正在执行')
  this.maintenance = true; this.revision++
  let started=false
  try {
   this.db.exec('BEGIN IMMEDIATE; PRAGMA defer_foreign_keys=ON'); this.transactionDepth++; started=true
   const value = await fn(); this.db.exec('COMMIT'); return value
  } catch (e) { if(started)this.db.exec('ROLLBACK'); throw e }
  finally { if(started)this.transactionDepth--; this.maintenance = false; this.revision++; this.lastCleanup = 0 }
 }
 maybeCleanup(time = now()) { if (!this.maintenance && time - this.lastCleanup >= 5 * 60000) { this.cleanup(time); this.lastCleanup = time } }
 cleanup(time = now()) {
  if (this.maintenance) return
  const cutoff = time - 30 * 86400000
  this.transaction(() => {
   this.run('DELETE FROM sessions WHERE expires<?', time)
   this.run("DELETE FROM links WHERE json_extract(data,'$.deletedAt')>0 AND json_extract(data,'$.deletedAt')<?", cutoff)
   // Delete leaves first. No full link scan, JSON parsing, or recursive depth sorting.
   while (this.run('DELETE FROM categories WHERE deleted_at>0 AND deleted_at<? AND NOT EXISTS(SELECT 1 FROM categories child WHERE child.parent_id=categories.id) AND NOT EXISTS(SELECT 1 FROM links WHERE category_id=categories.id)', cutoff).changes) {}
   this.run('DELETE FROM restore_tasks WHERE created_at<?',time-86400000)
  })
 }

 clearTrash(actor: User, all = false) { if (all) this.requireAdmin(actor); return this.transaction(() => { const items = this.links().filter(x => x.deletedAt && (all || x.ownerId === actor.id)); for (const x of items) this.run('DELETE FROM links WHERE id=?', x.id);const cats=this.categories(true),deleted=cats.filter(c=>c.deletedAt&&(all||c.ownerId===actor.id)).sort((a,b)=>this.depth(b.id,cats)-this.depth(a.id,cats));for(const c of deleted)this.run('DELETE FROM categories WHERE id=?',c.id);return { count: items.length, categories:deleted.length } }) }

 settings(): Settings { return JSON.parse(this.one('SELECT data FROM settings WHERE id=1')!.data) }
 users(): User[] { return this.all('SELECT * FROM users').map(x => this.user(x)) }
 user(x: Row): User { return { id: x.id, username: x.username, nickname: x.nickname || '', role: x.role, disabled: !!x.disabled, mustChangePassword: !!x.must_change } }
 requireAdmin(actor: User) { if (actor.role !== 'admin') fail(403, '需要管理员权限') }
 credentials(username: unknown, password: unknown) { const name = text(username, 32); if (!/^[\p{L}\p{N}_-]{3,32}$/u.test(name)) fail(400, '用户名须为3至32位字母、汉字、数字、下划线或短横线'); if (typeof password !== 'string' || password.length < 10 || password.length > 128) fail(400, '密码须为10至128位'); return name }
 createUser(username: unknown, password: unknown, role = 'user') { const name = this.credentials(username, password); if (this.one('SELECT id FROM users WHERE username=?', name)) fail(409, '用户名已存在'); const uid = id(); this.run('INSERT INTO users(id,username,hash,role) VALUES(?,?,?,?)', uid, name, hashPassword(String(password)), role); return this.user(this.one('SELECT * FROM users WHERE id=?', uid)!) }
 setup(username: unknown, password: unknown) { return this.transaction(() => { if (this.users().length) fail(403, '系统已完成初始化'); const user = this.createUser(username, password, 'admin'); this.seed(user); return user }) }
 seed(user: User) { const a = id(), b = id(), c = id(), d = id(); this.run('INSERT INTO categories(id,name,parent_id,owner_id,priority) VALUES(?,?,?,?,?)', a, '开发工具', null, null, 100); this.run('INSERT INTO categories(id,name,parent_id,owner_id,priority) VALUES(?,?,?,?,?)', b, '前端资源', a, null, 101); this.run('INSERT INTO categories(id,name,parent_id,owner_id,priority) VALUES(?,?,?,?,?)', c, '设计灵感', null, null, 102); this.run('INSERT INTO categories(id,name,parent_id,owner_id,priority) VALUES(?,?,?,?,?)', d, '我的项目', null, user.id, 103); for (const name of ['开发', '文档', '设计']) this.saveTag(user, { name }); for (const [name, url, categoryId, description, icon] of [['GitHub', 'https://github.com', a, '代码托管与开源协作平台', 'preset:code'], ['MDN Web Docs', 'https://developer.mozilla.org/zh-CN/', b, 'Web 开发文档与标准参考资料', 'preset:book'], ['Figma', 'https://www.figma.com', c, '在线协作设计工具', 'preset:design']]) this.saveLink(user, { name, url, categoryId, description, icon, public: true, priority: 100, tags: [], confirmDuplicate: true }) }
 login(username: string, password: string) { const x = this.one('SELECT * FROM users WHERE username=?', text(username)); if (!x || !verifyPassword(password, x.hash)) fail(401, '用户名或密码错误'); if (x.disabled) fail(403, '账号已禁用'); return this.user(x) }
 session(user: User) { const token = randomBytes(32).toString('hex'); this.run('INSERT INTO sessions VALUES(?,?,?)', digest(token), user.id, now() + 30 * 86400000); return token }
 resolveSession(token?: string): User | null { if (!token) return null; const x = this.one('SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>? AND u.disabled=0', digest(token), now()); return x ? this.user(x) : null }
 logout(token: string) { this.run('DELETE FROM sessions WHERE token=?', digest(token)) }
 saveProfile(actor: User, input: Row) { if (typeof input.nickname !== 'string' || input.nickname.trim().length > 32) fail(400, '昵称最多32个字符'); this.run('UPDATE users SET nickname=? WHERE id=?', input.nickname.trim(), actor.id); return this.user(this.one('SELECT * FROM users WHERE id=?', actor.id)!) }
 password(actor: User, input: Row) { const x = this.one('SELECT * FROM users WHERE id=?', actor.id)!; if (!verifyPassword(String(input.current || ''), x.hash)) fail(400, '当前密码错误'); this.credentials(actor.username, input.password); this.run('UPDATE users SET hash=?,must_change=0 WHERE id=?', hashPassword(input.password), actor.id); this.run('DELETE FROM sessions WHERE user_id=?', actor.id) }
 adminUser(actor: User, input: Row) { this.requireAdmin(actor); const target = this.users().find(x => x.id === input.id); if (!target) fail(404, '用户不存在'); if (target.id === actor.id) fail(400, '请通过账号管理修改自己'); if (target.role === 'admin') fail(400, '不能在此修改管理员'); if (input.action === 'reset') { const password = randomBytes(12).toString('base64url'); this.run('UPDATE users SET hash=?,must_change=1 WHERE id=?', hashPassword(password), target.id); this.run('DELETE FROM sessions WHERE user_id=?', target.id); return { password } } this.run('UPDATE users SET disabled=? WHERE id=?', input.disabled ? 1 : 0, target.id); this.run('DELETE FROM sessions WHERE user_id=?', target.id); return {} }
 createInvites(actor: User, count: number, days: number) { this.requireAdmin(actor); if (!Number.isInteger(count) || count < 1 || count > 50 || !Number.isInteger(days) || days < 1 || days > 365) fail(400, '数量1至50，有效期1至365天'); return this.transaction(() => Array.from({ length: count }, () => { const code = randomBytes(12).toString('base64url'); this.run('INSERT INTO invites VALUES(?,?,?,?,NULL,0)', id(), digest(code), code, now() + days * 86400000); return code })) }
 register(input: Row) { return this.transaction(() => { const invite = this.one('SELECT * FROM invites WHERE hash=?', digest(text(input.invite))); if (!invite || invite.revoked || invite.used_by || invite.expires < now()) fail(400, '邀请码无效、已使用或已过期'); const user = this.createUser(input.username, input.password); this.run('UPDATE invites SET used_by=? WHERE id=?', user.id, invite.id); return user }) }
 categories(includeDeleted = false): Category[] { return this.all('SELECT * FROM categories'+(includeDeleted?'':' WHERE deleted_at IS NULL')+' ORDER BY priority,id').map(x => ({ id: x.id, name: x.name, parentId: x.parent_id, ownerId: x.owner_id, priority: x.priority, deletedAt: x.deleted_at, deleteBatch: x.deleted_batch })) }
 depth(cid: string | null, cats = this.categories(), seen = new Set<string>()): number { if (!cid) return 0; if (seen.has(cid)) fail(400, '分类不可循环'); seen.add(cid); const c = cats.find(x => x.id === cid); if (!c) fail(400, '父分类不存在'); return 1 + this.depth(c.parentId, cats, seen) }
 saveCategory(actor: User, input: Row) { const cats = this.categories(), old = cats.find(x => x.id === input.id); if (input.id && !old) fail(404, '分类不存在'); if (old && actor.role !== 'admin' && old.ownerId !== actor.id) fail(403, '不能修改此分类'); const ownerId = old ? old.ownerId : input.public ? null : actor.id; if (!ownerId) this.requireAdmin(actor); const name = text(input.name, 80); if (!name) fail(400, '请输入分类名称'); const parentId = input.parentId || null; const parent = cats.find(x => x.id === parentId); if (parentId && (!parent || parent.ownerId !== ownerId)) fail(400, '父分类须属于相同的归属'); const priority = Number(input.priority ?? 100); if (!Number.isFinite(priority)) fail(400, '优先级必须为有效数值'); const c: Category = { id: old?.id || id(), name, ownerId, parentId, priority }; const next = [...cats.filter(x => x.id !== c.id), c]; this.depth(c.id, next); if (!old || old.parentId !== parentId) { const descendants = (cid: string): string[] => [cid, ...next.filter(x => x.parentId === cid).flatMap(x => descendants(x.id))]; if (descendants(c.id).some(cid => this.depth(cid, next) > this.settings().maxDepth)) fail(400, '超过最大分类层数') } this.run('INSERT INTO categories(id,name,parent_id,owner_id,priority) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,parent_id=excluded.parent_id,priority=excluded.priority', c.id, name, parentId, ownerId, priority); return c }
 categoryBranch(actor: User, cid: string) { const cats=this.categories(true),root=cats.find(c=>c.id===cid);if(!root)fail(404,'分类不存在');if(actor.role!=='admin'&&root.ownerId!==actor.id)fail(403,'没有权限');const branch:Category[]=[];const visit=(c:Category)=>{branch.push(c);for(const child of cats.filter(x=>x.parentId===c.id))visit(child)};visit(root);return branch }
 categoryDeletePreview(actor: User, cid: string) { const branch=this.categoryBranch(actor,cid),ids=new Set(branch.map(c=>c.id));return {subcategories:branch.length-1,links:this.links().filter(x=>ids.has(x.categoryId)).length} }
 deleteCategory(actor: User, cid: string) { return this.transaction(()=>{const branch=this.categoryBranch(actor,cid),ids=new Set(branch.map(c=>c.id)),deletedAt=now(),deleteBatch=id();for(const c of branch)if(!c.deletedAt)this.run('UPDATE categories SET deleted_at=?,deleted_batch=? WHERE id=?',deletedAt,deleteBatch,c.id);for(const x of this.links())if(ids.has(x.categoryId)&&!x.deletedAt)this.writeLink({...x,deletedAt,deleteBatch,updatedAt:deletedAt});return {subcategories:branch.length-1,links:this.links().filter(x=>ids.has(x.categoryId)).length} }) }
 deletedWithCategory(link:Link,category:Category){return !!link.deletedAt&&(category.deleteBatch?link.deleteBatch===category.deleteBatch:link.deletedAt===category.deletedAt)}
 categoryTrashRoot(actor:User,cid:string,restoreGroup=false) {
  let root=this.categoryBranch(actor,cid)[0]!
  if(!root.deletedAt)fail(400,'分类不在回收站')
  if(restoreGroup){const map=new Map(this.categories(true).map(c=>[c.id,c]));while(root.parentId&&map.get(root.parentId)?.deletedAt)root=map.get(root.parentId)!}
  return root
 }
 categoryTrashPreview(actor:User,cid:string,action:string){
  const root=this.categoryTrashRoot(actor,cid,action==='restore-group'),branch=this.categoryBranch(actor,root.id),map=new Map(branch.map(c=>[c.id,c]))
  return {name:root.name,subcategories:branch.length-1,links:this.links().filter(x=>{const c=map.get(x.categoryId);return c&&(action==='purge'||this.deletedWithCategory(x,c))}).length}
 }
 categoryTrashAction(actor: User, cid: string, action: string) {
  return this.transaction(()=>{
   const root=this.categoryTrashRoot(actor,cid,action==='restore-group'),branch=this.categoryBranch(actor,root.id),map=new Map(branch.map(c=>[c.id,c]))
   if(action==='restore'||action==='restore-group'){
    if(root.parentId&&!this.categories().some(c=>c.id===root.parentId))fail(400,'请先恢复父分类')
    const restore=branch.filter(c=>action==='restore-group'||c.deletedAt===root.deletedAt),restoredIds=new Set(restore.map(c=>c.id))
    for(const c of restore)this.run('UPDATE categories SET deleted_at=NULL,deleted_batch=NULL WHERE id=?',c.id)
    for(const x of this.links()){const category=map.get(x.categoryId);if(category&&restoredIds.has(category.id)&&x.deletedAt&&this.deletedWithCategory(x,category))this.writeLink({...x,deletedAt:null,deleteBatch:null,updatedAt:now()})}
   }else if(action==='purge'){
    for(const x of this.links())if(map.has(x.categoryId))this.run('DELETE FROM links WHERE id=?',x.id)
    for(const c of [...branch].reverse())this.run('DELETE FROM categories WHERE id=?',c.id)
   }else fail(400,'无效的分类操作')
   return {ok:true}
  })
 }


 links(): Link[] { return this.all('SELECT l.*,u.username FROM links l JOIN users u ON u.id=l.owner_id').map(x => ({ ...JSON.parse(x.data), id: x.id, ownerId: x.owner_id, categoryId: x.category_id, ownerName: x.username })) }
 actualPublic(x: Link) { return x.public && x.status !== 'rejected' && !x.deletedAt && this.categories().find(c => c.id === x.categoryId)?.ownerId === null }
 visible(x: Link, actor: User | null, admin = false) { return admin && actor?.role === 'admin' || !x.deletedAt && (actor?.id === x.ownerId || this.actualPublic(x)) }
 writeLink(x: Link) { const { ownerName, ...data } = x; this.run('INSERT INTO links VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET category_id=excluded.category_id,data=excluded.data', x.id, x.ownerId, x.categoryId, JSON.stringify(data)) }
 saveLink(actor: User, input: Row) { const old = this.links().find(x => x.id === input.id); if (input.id && !old) fail(404, '链接不存在'); if (old && old.ownerId !== actor.id && actor.role !== 'admin') fail(403, '只能编辑自己创建的链接'); const ownerId = old?.ownerId || actor.id, category = this.categories().find(x => x.id === input.categoryId); if (!category || category.ownerId && category.ownerId !== ownerId) fail(400, '无效的分类归属'); const url = text(input.url, 4096), name = text(input.name, 150); if (!name || !validUrl(url)) fail(400, '请填写名称和有效网址'); const isPublic = !!input.public; if (isPublic && category.ownerId) fail(400, '个人分类不能公开分享'); const icon = text(input.icon, 4096); if (icon && !(icon.startsWith('preset:') && genericIcons.includes(icon.slice(7))) && !/^https?:\/\//i.test(icon)) fail(400, '图标仅支持HTTP/HTTPS URL或预置通用图标'); const ownTags = this.tags(ownerId).map(x => x.name); const tags = [...new Set<string>((Array.isArray(input.tags) ? input.tags : []).map((t: unknown) => text(t, 30)))]; if (tags.some(t => !ownTags.includes(t))) fail(400, '只能选择链接所有者已有标签'); const duplicates = this.links().filter(x => x.id !== old?.id && !x.deletedAt && x.url === url && this.visible(x, actor, false)); if (duplicates.length && !input.confirmDuplicate) fail(409, '网址已存在，确认后可继续保存', { duplicates: duplicates.map(x => ({ name: x.name, categoryId: x.categoryId })) }); let priority = Number(input.priority ?? 100); if (!Number.isFinite(priority)) fail(400, '优先级必须为有效数值'); if (actor.role !== 'admin' && isPublic) priority = old?.public && old.categoryId === category.id ? old.priority : Math.max(99, ...this.links().filter(x => x.categoryId === category.id && x.public && !x.deletedAt).map(x => x.priority)) + 1; const x: Link = { id: old?.id || id(), ownerId, categoryId: category.id, name, url, icon, description: text(input.description, 2000), public: isPublic, status: actor.role === 'admin' || !isPublic ? 'approved' : 'pending', reason: '', priority, deletedAt: old?.deletedAt || null, createdAt: old?.createdAt || now(), updatedAt: now(), tags, pinned: old?.pinned || false, pinPriority: old?.pinPriority || 100 }; validateLinkFields(x); this.writeLink(x); return x }
 linkAction(actor: User, input: Row) { const x = this.links().find(x => x.id === input.id); if (!x) fail(404, '链接不存在'); const admin = actor.role === 'admin'; if (!admin && x.ownerId !== actor.id) fail(403, '只能管理自己的链接'); switch (input.action) { case 'delete': x.deletedAt = now(); x.deleteBatch=id(); break; case 'restore': if (!this.categories().some(c => c.id === x.categoryId)) fail(400, '请先恢复原分类'); x.deletedAt = null; x.deleteBatch=null; break; case 'purge': if (!x.deletedAt) fail(400, '请先移入回收站'); this.run('DELETE FROM links WHERE id=?', x.id); return; case 'pin': if (x.ownerId !== actor.id) fail(403, '仅可设置自己链接的常用状态'); x.pinned = !!input.pinned; break; case 'pinPriority': if (x.ownerId !== actor.id || !Number.isFinite(Number(input.priority))) fail(400, '无效常用排序'); x.pinPriority = Number(input.priority); break; case 'approve': this.requireAdmin(actor); x.status = 'approved'; x.reason = ''; this.notice(x.ownerId, '链接审核已通过', x.name, x.id); break; case 'reject': this.requireAdmin(actor); if (!text(input.reason)) fail(400, '请输入撤回原因'); x.status = 'rejected'; x.reason = text(input.reason, 500); this.notice(x.ownerId, '链接已撤回', x.name + '：' + x.reason, x.id); break; default: fail(400, '不支持的操作') } x.updatedAt = now(); this.writeLink(x) }
 resetPriority(actor: User, categoryId?: string, personal = false) { return this.transaction(() => { const groups = new Map<string, Link[]>(); for (const x of this.links().filter(x => !x.deletedAt && (!categoryId || x.categoryId === categoryId) && (actor.role === 'admin' && !personal || x.ownerId === actor.id && !x.public))) { if (!groups.has(x.categoryId)) groups.set(x.categoryId, []); groups.get(x.categoryId)!.push(x) } let count = 0; for (const links of groups.values()) links.sort(compareLinks).forEach((x, i) => { x.priority = 100 + i; this.writeLink(x); count++ }); return { count, categories: groups.size } }) }
 tags(ownerId: string): Tag[] { return this.all('SELECT * FROM tags WHERE owner_id=? ORDER BY name', ownerId).map(x => ({ id: x.id, ownerId, name: x.name })) }
 saveTag(actor: User, input: Row) { const old = input.id ? this.one('SELECT * FROM tags WHERE id=? AND owner_id=?', input.id, actor.id) : undefined; if (input.id && !old) fail(403, '标签不属于自己'); const name = text(input.name, 30); if (!name || /\s/.test(name)) fail(400, '标签不能为空或包含空格'); if (this.one('SELECT id FROM tags WHERE owner_id=? AND name=? AND id<>?', actor.id, name, input.id || '')) fail(409, '标签已存在'); return this.transaction(() => { const tid = old?.id || id(); if (old) { this.run('UPDATE tags SET name=? WHERE id=?', name, tid); for (const x of this.links().filter(x => x.ownerId === actor.id && x.tags.includes(old.name))) { x.tags = x.tags.map(t => t === old.name ? name : t); this.writeLink(x) } } else this.run('INSERT INTO tags VALUES(?,?,?)', tid, actor.id, name); return { id: tid, name, ownerId: actor.id } }) }
 deleteTag(actor: User, tid: string) { const old = this.one('SELECT * FROM tags WHERE id=? AND owner_id=?', tid, actor.id); if (!old) fail(403, '标签不属于自己'); this.transaction(() => { for (const x of this.links().filter(x => x.ownerId === actor.id)) { x.tags = x.tags.filter(t => t !== old.name); this.writeLink(x) } this.run('DELETE FROM tags WHERE id=?', tid) }) }
 notice(uid: string, title: string, message: string, linkId: string | null = null) { const nid = id(); this.run('INSERT INTO notices VALUES(?,?,?)', nid, uid, JSON.stringify({ id: nid, title, message, linkId, read: false, createdAt: now() })) }
 preferences(uid?: string): Preferences { const x = uid && this.one('SELECT data FROM preferences WHERE user_id=?', uid); return { ...defaultPreferences, theme: this.settings().defaultTheme as Preferences['theme'], engine: this.settings().defaultEngine || 'local', ...(x ? JSON.parse(x.data) : {}) } }
 savePreferences(actor: User, input: Row) { if (!['clean', 'tech', 'warm'].includes(input.theme) || !/^#[a-f\d]{6}$/i.test(input.primary) || !['classic','outline','soft','stripe','poster','compact','bookmark'].includes(input.card)) fail(400, '无效的外观设置'); const value: Preferences = { theme: input.theme, primary: input.primary, card: input.card, engine: text(input.engine || 'local', 40) }; validatePreferences(value); this.run('INSERT INTO preferences VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data', actor.id, JSON.stringify(value)); return value }
 saveSettings(actor: User, input: Row) { this.requireAdmin(actor); if (!Number.isInteger(Number(input.maxDepth)) || input.maxDepth < 1 || input.maxDepth > 20 || !text(input.name)) fail(400, '请检查网站名称及层数'); const settings: Settings = { name: text(input.name, 40), tagline: text(input.tagline, 150), maxDepth: Number(input.maxDepth), defaultTheme: ['clean','tech','warm'].includes(input.defaultTheme) ? input.defaultTheme : 'clean', defaultEngine: text(input.defaultEngine || 'local',40), engines: this.settings().engines }; if (Array.isArray(input.engines)) settings.engines = input.engines.map((e: Row) => { if (!e.url.includes('{query}') || !/^https?:\/\//i.test(e.url)) fail(400, '搜索地址须为HTTP/HTTPS且包含{query}'); return { id: text(e.id || id(), 40), name: text(e.name, 30), url: text(e.url, 2000), enabled: !!e.enabled } }); if(settings.defaultEngine!=='local'&&!settings.engines.some(e=>e.id===settings.defaultEngine&&e.enabled))settings.defaultEngine='local';validateSettings(settings); this.run('UPDATE settings SET data=? WHERE id=1', JSON.stringify(settings)); return settings }
 snapshot(actor: User | null, admin = false, summary = false) { if (admin && actor?.role !== 'admin') fail(403, '没有全站管理权限'); const cats = this.categories(true).filter(c => admin || !c.ownerId || c.ownerId === actor?.id); const publicCategories = new Set(cats.filter(c=>!c.deletedAt&&!c.ownerId).map(c=>c.id)); const links = summary ? [] : this.links().filter(x => admin || x.ownerId === actor?.id || x.public && x.status!=='rejected' && !x.deletedAt && publicCategories.has(x.categoryId)); return { user: actor, setupRequired: !this.users().length, settings: this.settings(), preferences: this.preferences(actor?.id), counts: actor ? linkCounts(this,actor,admin) : undefined, trashCategoryCounts: actor ? Object.fromEntries(this.all("SELECT category_id,COUNT(*) AS n FROM links WHERE json_extract(data,'$.deletedAt')>0"+(admin?'':' AND owner_id=?')+' GROUP BY category_id',...(admin?[]:[actor.id])).map(x=>[x.category_id,x.n])) : {}, categories: cats.filter(c=>!c.deletedAt), trashedCategories: cats.filter(c=>c.deletedAt&&(admin||c.ownerId===actor?.id)), links, tags: actor ? this.tags(actor.id) : [], tagLibraries: admin ? Object.fromEntries(this.users().map(u => [u.id, this.tags(u.id)])) : {} } }
}
export function compareLinks(a: Link, b: Link) { return Number(!a.public || a.status === 'rejected') - Number(!b.public || b.status === 'rejected') || a.priority - b.priority || a.createdAt - b.createdAt || a.id.localeCompare(b.id) }
let instance: Store | undefined
export function getStore() { if (!instance) { instance = new Store(); if (!instance.users().length && process.env.QIYE_ADMIN_USERNAME && process.env.QIYE_ADMIN_PASSWORD) instance.setup(process.env.QIYE_ADMIN_USERNAME, process.env.QIYE_ADMIN_PASSWORD) } return instance }
