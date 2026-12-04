import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { mkdtempSync, unlinkSync, existsSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../server/core/store.ts'
import { createBackup, validateBackup } from '../server/core/backup.ts'
import { previewRestore, startRestore, restoreStatus, restoreImmediately } from '../server/core/restore-tasks.ts'

test('完整校验拒绝危险网址、错误角色、跨用户分类、循环层级和不合法设置，且不改变数据', async () => {
  const store = new Store(':memory:')
  try {
    store.setup('admin', 'correct-password-123')
    const original = createBackup(store)
    const mutations = [
      (b: any) => { const link = JSON.parse(b.tables.links[0].data); link.url = 'javascript:alert(1)'; b.tables.links[0].data = JSON.stringify(link) },
      (b: any) => { b.tables.users[0].role = 'superuser' },
      (b: any) => { b.tables.categories[0].parent_id = b.tables.categories[0].id },
      (b: any) => { b.tables.categories[0].owner_id = 'missing-user' },
      (b: any) => { b.tables.links[0].owner_id = 'missing-user' },
      (b: any) => { const settings = JSON.parse(b.tables.settings[0].data); settings.engines[0].url = 'javascript:{query}'; b.tables.settings[0].data = JSON.stringify(settings) },
      (b: any) => { b.tables.users[0].hash = 'bad-hash' },
      (b: any) => { b.tables.categories[0].deleted_at = Date.now() },
      (b: any) => { b.tables.users.push({ ...b.tables.users[0] }) },
    ]
    for (const mutate of mutations) {
      const backup = structuredClone(original); mutate(backup)
      await assert.rejects(validateBackup(backup))
      assert.deepEqual(createBackup(store).tables, original.tables)
    }
    const legacy = structuredClone(original)
    for (const row of legacy.tables.users) delete row.nickname
    for (const row of legacy.tables.categories) delete row.deleted_at
    await validateBackup(legacy)
  } finally { store.db.close() }
})

test('上传只产生预览，明确提交后执行任务；状态令牌隔离并在完成后退出会话', async () => {
  const store = new Store(':memory:')
  try {
    const admin = store.setup('admin', 'correct-password-123'), token = store.session(admin)
    const backup = createBackup(store)
    const value = JSON.parse(backup.tables.links[0]!.data); value.name = '恢复后的名称'; backup.tables.links[0]!.data = JSON.stringify(value)
    const preview = await previewRestore(store, admin, backup)
    assert.equal(store.links()[0]!.name, 'GitHub')
    assert.equal(restoreStatus(store, preview.token)?.state, 'ready')
    assert.equal(restoreStatus(store, 'wrong-token'), null)
    assert.throws(() => startRestore(store, admin, preview.id, 'wrong-token'))
    startRestore(store, admin, preview.id, preview.token)
    assert.equal(store.maintenance, true)
    assert.throws(() => startRestore(store, admin, preview.id, preview.token))
    for (let i = 0; i < 100 && restoreStatus(store, preview.token)?.state === 'running'; i++) await tick()
    assert.equal(restoreStatus(store, preview.token)?.state, 'completed')
    assert.equal(store.maintenance, false)
    assert(store.links().some(x => x.name === '恢复后的名称'))
    assert.equal(store.resolveSession(token), null)
    assert.equal(store.one('SELECT backup FROM restore_tasks WHERE id=?', preview.id)?.backup, '')
  } finally { store.db.close() }
})

test('写入失败时恢复事务回滚并保留会话，任务明确标记失败', async () => {
  const store = new Store(':memory:')
  try {
    const admin = store.setup('admin', 'correct-password-123'), token = store.session(admin), before = createBackup(store)
    const preview = await previewRestore(store, admin, before)
    store.db.exec("CREATE TRIGGER reject_restore BEFORE INSERT ON links BEGIN SELECT RAISE(ABORT,'模拟磁盘写入失败'); END")
    startRestore(store, admin, preview.id, preview.token)
    for (let i = 0; i < 100 && restoreStatus(store, preview.token)?.state === 'running'; i++) await tick()
    assert.equal(restoreStatus(store, preview.token)?.state, 'failed')
    assert.match(restoreStatus(store, preview.token)!.stage, /原有数据已保留/)
    assert.deepEqual(createBackup(store).tables, before.tables)
    assert.equal(store.resolveSession(token)?.id, admin.id)
    assert.equal(store.maintenance, false)
  } finally { store.db.close() }
})

test('恢复保留分类回收站且清除旧图标任务，超过8MB的有效备份可以恢复', async () => {
  const store = new Store(':memory:')
  try {
    const admin = store.setup('admin', 'correct-password-123'), category = store.categories().find(c => !c.ownerId)!
    const template = store.links()[0]!
    store.transaction(() => {
      for (let i = 0; i < 4500; i++) store.writeLink({ ...template, id: 'large-' + i, name: '大备份 ' + i, url: 'https://large.example/' + i, description: '测'.repeat(1000) })
    })
    store.deleteCategory(admin, category.id)
    store.run('INSERT INTO icon_jobs VALUES(?,?,?)', admin.id, 'admin', '{}')
    const backup = createBackup(store)
    assert(Buffer.byteLength(JSON.stringify(backup)) > 8 * 1024 * 1024)
    await restoreImmediately(store, admin, backup)
    assert(store.snapshot(admin, true).trashedCategories.some(c => c.id === category.id))
    assert.equal(store.all('SELECT * FROM icon_jobs').length, 0)
    assert.equal(store.links().length, 4503)
  } finally { store.db.close() }
})

test('服务重启后未完成任务标记中断，可凭原令牌查看结果', async () => {
  const directory=mkdtempSync(join(tmpdir(),'qiye-restore-')),path=join(directory,'test.sqlite')
  let store=new Store(path)
  try{
    const admin=store.setup('admin','correct-password-123'),before=createBackup(store)
    const preview=await previewRestore(store,admin,before)
    store.run("UPDATE restore_tasks SET status=json_set(status,'$.state','running') WHERE id=?",preview.id)
    store.db.close();store=new Store(path)
    assert.equal(restoreStatus(store,preview.token)?.state,'failed')
    assert.match(restoreStatus(store,preview.token)!.stage,/服务重启/)
    assert.deepEqual(createBackup(store).tables,before.tables)
  }finally{store.db.close();for(const file of [path,path+'-wal',path+'-shm'])if(existsSync(file))unlinkSync(file);rmdirSync(directory)}
})
