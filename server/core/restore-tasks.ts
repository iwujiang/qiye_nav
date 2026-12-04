import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { setImmediate as yieldTurn } from 'node:timers/promises'
import { validateBackup, writeBackup, type Backup } from './backup.ts'
import { fail } from './errors.ts'
import type { Store } from './store.ts'
import type { User } from '../../shared/types.ts'

const hash = (token: string) => createHash('sha256').update(token).digest('hex')
export interface RestoreStatus { id: string; state: 'ready' | 'running' | 'completed' | 'failed'; stage: string; processed: number; total: number; error: string }
function saveStatus(store: Store, status: RestoreStatus) { store.run('UPDATE restore_tasks SET status=? WHERE id=?', JSON.stringify(status), status.id) }
const active = new WeakMap<Store, RestoreStatus>()

export async function previewRestore(store: Store, actor: User, input: unknown) {
  store.requireAdmin(actor)
  const backup = await validateBackup(input, async () => { await yieldTurn() })
  if (store.maintenance) fail(503, '系统正在恢复，请稍候')
  const id = randomUUID(), token = randomBytes(32).toString('hex')
  const status: RestoreStatus = { id, state: 'ready', stage: '校验完成，等待确定恢复', processed: 0, total: 0, error: '' }
  store.run('DELETE FROM restore_tasks WHERE created_at<?', Date.now() - 86400000)
  // Each administrator keeps only their latest preview, avoiding accumulated large files.
  store.run("DELETE FROM restore_tasks WHERE user_id=? AND json_extract(status,'$.state')!='running'", actor.id)
  store.run('INSERT INTO restore_tasks VALUES(?,?,?,?,?,?)', id, actor.id, hash(token), JSON.stringify(status), JSON.stringify(backup), Date.now())
  return { id, token, counts: Object.fromEntries(Object.entries(backup.tables).map(([t, rows]) => [t, rows.length])) }
}

export function restoreStatus(store: Store, token?: string): RestoreStatus | null {
  if (!token) return null
  const row = store.one('SELECT id,status FROM restore_tasks WHERE token_hash=? AND created_at>?', hash(token), Date.now() - 86400000)
  if (!row) return null
  const running = active.get(store)
  return running && running.id === row.id ? { ...running } : JSON.parse(row.status)
}

export function startRestore(store: Store, actor: User, id: string, token?: string) {
  store.requireAdmin(actor)
  if (store.maintenance) fail(409, '已有恢复任务正在执行')
  const row = store.one('SELECT * FROM restore_tasks WHERE id=? AND user_id=? AND token_hash=? AND created_at>?', id, actor.id, hash(token || ''), Date.now() - 86400000)
  if (!row) fail(404, '恢复预览已过期，请重新上传')
  const status: RestoreStatus = JSON.parse(row.status)
  if (status.state !== 'ready') fail(409, '该恢复任务已提交，请查看执行结果')
  status.state = 'running'; status.stage = '正在准备恢复'
  saveStatus(store, status); active.set(store, status)
  // Acquire the maintenance lock before returning, so a second click cannot start another task.
  void executeRestore(store, row.backup, status)
  return { ...status }
}

async function executeRestore(store: Store, json: string, status: RestoreStatus) {
  try {
    await store.exclusiveTransaction(async () => {
      await yieldTurn()
      const backup: Backup = JSON.parse(json)
      status.stage = '正在写入并校验数据'
      await writeBackup(store, backup, async (processed, total) => {
        status.processed = processed; status.total = total
        await yieldTurn()
      })
    })
    status.state = 'completed'; status.stage = '恢复完成，请使用备份中的账号登录'; status.processed = status.total
  } catch (e) {
    status.state = 'failed'; status.stage = '恢复失败，原有数据已保留'; status.error = e instanceof Error ? e.message : '恢复失败'
  } finally {
    saveStatus(store, status)
    store.run("UPDATE restore_tasks SET backup='' WHERE id=?", status.id)
    active.delete(store)
  }
}

export async function restoreImmediately(store: Store, actor: User, input: unknown) {
  store.requireAdmin(actor)
  const backup = await validateBackup(input, async () => { await yieldTurn() })
  await store.exclusiveTransaction(async () => { await writeBackup(store, backup, async () => { await yieldTurn() }) })
  return { ok: true }
}
