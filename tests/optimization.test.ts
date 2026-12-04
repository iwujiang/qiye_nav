import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Store } from '../server/core/store.ts'
import { listLinks, reorderPins, moveLink } from '../server/core/link-queries.ts'
import { importBookmarks } from '../server/core/bookmarks.ts'
import { refreshIcons } from '../server/core/icons.ts'

test('服务端分页不越权，支持搜索筛选、回收站和删除后页码回退', () => {
  const store = new Store(':memory:')
  try {
    const admin = store.setup('admin', 'correct-password-123'), user = store.createUser('friend', 'friend-password-123'), other = store.createUser('another', 'another-password-123'), category = store.categories()[0]!
    const template = store.links()[0]!
    for (let i = 0; i < 23; i++) store.writeLink({ ...template, id: 'page-' + i, ownerId: user.id, categoryId: category.id, name: '个人记录 ' + i, public: false })
    store.writeLink({ ...template, id: 'other-private', ownerId: other.id, public: false, name: '他人私有' })
    assert.equal(listLinks(store, user, {}).total, 23)
    assert.equal(listLinks(store, user, { page: 2 }).items.length, 10)
    assert.equal(listLinks(store, user, { page: 999 }).page, 3)
    assert.equal(listLinks(store, user, { query: '他人私有' }).total, 0)
    assert.throws(() => listLinks(store, user, { scope: 'admin' }))
    assert.equal(listLinks(store, admin, { scope: 'admin' }).total, 27)
    for (const link of listLinks(store, user, { page: 3 }).items) store.linkAction(user, { id: link.id, action: 'delete' })
    assert.equal(listLinks(store, user, { page: 3 }).page, 2)
    assert.equal(listLinks(store, user, { mode: 'trash' }).total, 3)
    assert.deepEqual(store.snapshot(user, false, true).links, [])
  } finally { store.db.close() }
})

test('常用排序完整校验后事务写入，越权和重复ID不会部分保存', () => {
  const store = new Store(':memory:')
  try {
    const admin = store.setup('admin', 'correct-password-123'), user = store.createUser('friend', 'friend-password-123')
    const links = store.links().slice(0, 2)
    for (const x of links) store.linkAction(admin, { id: x.id, action: 'pin', pinned: true })
    const before = store.links()
    assert.throws(() => reorderPins(store, user, links.map(x => x.id)))
    assert.throws(() => reorderPins(store, admin, [links[0]!.id, 'missing']))
    assert.throws(() => reorderPins(store, admin, [links[0]!.id, links[0]!.id]))
    assert.deepEqual(store.links(), before)
    reorderPins(store, admin, links.map(x => x.id).reverse())
    assert.equal(store.links().find(x => x.id === links[1]!.id)!.pinPriority, 100)
  } finally { store.db.close() }
})

test('首页查询和大量导入不会按链接数量重复全量读取', () => {
  const store = new Store(':memory:')
  try {
    const admin = store.setup('admin', 'correct-password-123')
    let categoryReads = 0, linkReads = 0
    const categories = store.categories.bind(store), links = store.links.bind(store)
    store.categories = (...args) => { categoryReads++; return categories(...args) }
    store.links = () => { linkReads++; return links() }
    store.snapshot(null)
    assert.equal(categoryReads, 1)
    categoryReads = 0; linkReads = 0
    const html = '<DL><H3>批量分类</H3><DL>' + Array.from({ length: 1000 }, (_, i) => '<A HREF="https://import.example/' + i + '">链接 ' + i + '</A>').join('') + '</DL></DL>'
    const result = importBookmarks(store, admin, { html, duplicates: 'skip' })
    assert.equal(result.count, 1000)
    assert.equal(categoryReads, 1)
    assert.equal(linkReads, 1)
  } finally { store.db.close() }
})

test('恢复整组包含已删除的父分类，同时保留之前单独删除的链接', () => {
  const store = new Store(':memory:')
  try {
    const admin = store.setup('admin', 'correct-password-123'), root = store.categories().find(c => !c.ownerId)!, child = store.saveCategory(admin, { name: '测试子分类', parentId: root.id, public: true })
    const template = store.links()[0]!, old = { ...template, id: 'previous-deleted', categoryId: child.id, deletedAt: Date.now() - 10000 }
    store.writeLink(old); store.deleteCategory(admin, root.id)
    store.categoryTrashAction(admin, child.id, 'restore-group')
    assert(store.categories().some(c => c.id === root.id))
    assert(store.categories().some(c => c.id === child.id))
    assert(store.links().find(x => x.id === old.id)!.deletedAt)
  } finally { store.db.close() }
})

test('维护锁期间清理跳过；恢复前发出的图标请求不会覆盖恢复后的数据', async () => {
  const store = new Store(':memory:')
  try {
    const admin = store.setup('admin', 'correct-password-123'), link = store.links()[0]!
    await refreshIcons(store, admin, [link.id], async () => { store.revision++; return 'https://example.com/stale.ico' })
    assert.equal(store.links().find(x => x.id === link.id)!.icon, link.icon)
    let calls = 0; const cleanup = store.cleanup.bind(store); store.cleanup = (...args) => { calls++; return cleanup(...args) }
    store.maybeCleanup(Date.now()); store.maybeCleanup(Date.now()); assert.equal(calls, 1)
    store.maintenance = true; store.maybeCleanup(Date.now() + 600000); assert.equal(calls, 1)
    store.maintenance = false
  } finally { store.db.close() }
})

test('相同毫秒内独立删除链接和分类，恢复分类不会误恢复独立删除记录',()=>{
 const store=new Store(':memory:'),original=Date.now
 try{
  const admin=store.setup('admin','correct-password-123'),link=store.links()[0]!
  const time=Date.now();Date.now=()=>time
  store.linkAction(admin,{id:link.id,action:'delete'})
  store.deleteCategory(admin,link.categoryId)
  store.categoryTrashAction(admin,link.categoryId,'restore-group')
  assert(store.links().find(x=>x.id===link.id)!.deletedAt)
 }finally{Date.now=original;store.db.close()}
})

test('私有链接拖拽仅调整本人记录，不受同公共分类中其他用户私有链接影响',()=>{
 const store=new Store(':memory:')
 try{
  const admin=store.setup('admin','correct-password-123'),user=store.createUser('friend','friend-password-123'),other=store.createUser('another','another-password-123'),template=store.links()[0]!
  const own=[{...template,id:'own-a',ownerId:user.id,public:false,priority:100},{...template,id:'own-b',ownerId:user.id,public:false,priority:101}],foreign={...template,id:'foreign',ownerId:other.id,public:false,priority:150}
  for(const link of [...own,foreign])store.writeLink(link)
  moveLink(store,user,'own-b','own-a')
  assert.equal(store.links().find(x=>x.id==='own-b')!.priority,100)
  assert.equal(store.links().find(x=>x.id==='foreign')!.priority,150)
  assert.throws(()=>moveLink(store,user,'foreign','own-a'))
  assert.throws(()=>moveLink(store,user,'own-a','own-b',true))
 }finally{store.db.close()}
})
