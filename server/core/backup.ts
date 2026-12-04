import { AppError, fail } from './errors.ts'
import type { Store } from './store.ts'
import { validateLinkFields, validatePreferences, validateSettings, validText } from './validation.ts'
import { BACKUP_MAX_BYTES, BACKUP_MAX_RECORDS } from '../../shared/limits.ts'

export const backupTables = ['users', 'categories', 'links', 'tags', 'invites', 'notices', 'preferences', 'settings'] as const
type Table = typeof backupTables[number]
type Row = Record<string, any>
export interface Backup { format: 'qiye-backup-v1'; createdAt?: number; tables: Record<Table, Row[]> }
export type Checkpoint = (processed: number, total: number) => Promise<void>
const object = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value)
const timestamp = (value: unknown, nullable = false) => nullable && value == null || typeof value === 'number' && Number.isFinite(value) && value >= 0
function parsed(row: Row, label: string): Row {
  try { const value = JSON.parse(row.data); if (object(value)) return value } catch {}
  return fail(400, label + '内容不是有效的 JSON 对象')
}

export function createBackup(store: Store): Backup {
  const backup: Backup = { format: 'qiye-backup-v1', createdAt: Date.now(), tables: Object.fromEntries(backupTables.map(t => [t, store.all('SELECT * FROM ' + t)])) as Backup['tables'] }
  if (backupTables.some(t => backup.tables[t].length > BACKUP_MAX_RECORDS) || Buffer.byteLength(JSON.stringify(backup)) > BACKUP_MAX_BYTES) fail(413, '备份超过可恢复上限（64MB，每表最多10万条），请先清理过期或不再需要的数据')
  return backup
}

// The preview and execution use this exact validator. No production data is changed here.
export async function validateBackup(input: unknown, checkpoint?: Checkpoint): Promise<Backup> {
  if (!object(input) || input.format !== 'qiye-backup-v1' || !object(input.tables)) fail(400, '备份格式无效')
  const tables = {} as Backup['tables'], maps = {} as Record<Table, Map<string | number, Row>>
  let processed = 0, total = 0
  for (const t of backupTables) {
    if (!Array.isArray(input.tables[t]) || input.tables[t].length > BACKUP_MAX_RECORDS) fail(400, t + '表缺失或记录数超过10万条')
    tables[t] = input.tables[t]
    total += tables[t].length
    maps[t] = new Map()
  }
  for (const t of backupTables) for (const [index, row] of tables[t].entries()) {
    if (!object(row)) fail(400, t + '第' + (index + 1) + '条记录无效')
    const key = t === 'preferences' ? row.user_id : row.id
    if (t === 'settings' ? key !== 1 : !validText(key, 200)) fail(400, t + '第' + (index + 1) + '条记录标识无效')
    if (maps[t].has(key)) fail(400, t + '存在重复标识：' + key)
    maps[t].set(key, row)
    if (++processed % 200 === 0) await checkpoint?.(processed, total * 2)
  }
  const users = maps.users, cats = maps.categories, tagNames = new Map<string, Set<string>>(), usernames = new Set<string>(), inviteHashes = new Set<string>()
  for (const row of tables.tags) {
    if (!users.has(row.owner_id) || !validText(row.name, 30) || /\s/.test(row.name)) fail(400, '标签归属或名称无效')
    const names = tagNames.get(row.owner_id) || new Set<string>()
    if (names.has(row.name)) fail(400, '同一用户存在重复标签')
    names.add(row.name); tagNames.set(row.owner_id, names)
  }
  for (const t of backupTables) for (const [index, row] of tables[t].entries()) {
    try {
      if (t === 'users') {
        if (!validText(row.username, 32) || !/^[\p{L}\p{N}_-]{3,32}$/u.test(row.username) || usernames.has(row.username.toLowerCase()) || !/^[a-f0-9]{32}:[a-f0-9]{128}$/i.test(row.hash) || !['admin', 'user'].includes(row.role) || ![0, 1].includes(row.disabled) || ![0, 1].includes(row.must_change) || !validText(row.nickname ?? '', 32, true)) fail(400, '账号、密码哈希或角色无效')
        usernames.add(row.username.toLowerCase())
      } else if (t === 'categories') {
        if (!validText(row.name, 80) || !Number.isFinite(row.priority) || row.owner_id != null && !users.has(row.owner_id) || !timestamp(row.deleted_at, true) || row.deleted_batch != null && !validText(row.deleted_batch,200)) fail(400, '分类名称、归属或删除时间无效')
        if (row.parent_id != null) {
          const parent = cats.get(row.parent_id)
          if (!parent || parent.owner_id !== row.owner_id || !row.deleted_at && parent.deleted_at) fail(400, '父分类不存在、归属不同或已被删除')
        }
      } else if (t === 'links') {
        const value = parsed(row, '链接'), category = cats.get(row.category_id)
        validateLinkFields(value)
        if(value.deleteBatch!=null&&!validText(value.deleteBatch,200))fail(400,'链接删除批次无效')
        if (!users.has(row.owner_id) || !category || category.owner_id != null && category.owner_id !== row.owner_id || value.public && category.owner_id != null) fail(400, '链接分类或用户归属无效')
        if (typeof value.public !== 'boolean' || typeof value.pinned !== 'boolean' || !['pending', 'approved', 'rejected'].includes(value.status) || !Number.isFinite(value.pinPriority) || !validText(value.reason ?? '', 500, true) || !timestamp(value.createdAt) || !timestamp(value.updatedAt) || !timestamp(value.deletedAt, true) || category.deleted_at && !value.deletedAt) fail(400, '链接状态、时间或分类状态无效')
        if (value.tags.some((tag: string) => !tagNames.get(row.owner_id)?.has(tag))) fail(400, '链接含不属于创建者的标签')
      } else if (t === 'preferences') {
        if (!users.has(row.user_id)) fail(400, '偏好设置用户不存在')
        validatePreferences(parsed(row, '偏好设置'))
      } else if (t === 'settings') validateSettings(parsed(row, '系统设置'))
      else if (t === 'invites') {
        if (!validText(row.hash, 200) || inviteHashes.has(row.hash) || !validText(row.code, 200) || !timestamp(row.expires) || ![0, 1].includes(row.revoked) || row.used_by != null && !users.has(row.used_by)) fail(400, '邀请码字段、哈希唯一性或用户归属无效')
        inviteHashes.add(row.hash)
      } else if (t === 'notices') {
        const value = parsed(row, '通知')
        if (!users.has(row.user_id) || !validText(value.title, 500) || !validText(value.message, 10000, true) || typeof value.read !== 'boolean' || !timestamp(value.createdAt) || value.linkId != null && !validText(value.linkId, 200)) fail(400, '通知内容或用户归属无效')
      }
    } catch (e) { if (e instanceof AppError) fail(400, t + '第' + (index + 1) + '条：' + e.message); throw e }
    if (++processed % 200 === 0) await checkpoint?.(processed, total * 2)
  }
  const checked = new Map<string, number>()
  for (const c of tables.categories) {
    let current: Row | undefined = c
    const path = new Set<string>()
    while (current && !checked.has(current.id)) {
      if (path.has(current.id)) fail(400, '分类层级存在循环')
      path.add(current.id); current = cats.get(current.parent_id)
    }
    let depth=current?checked.get(current.id)||0:0
    for (const cid of [...path].reverse()) {
      if(++depth>20)fail(400,'分类层级超过20层上限')
      checked.set(cid,depth)
    }
  }
  if (tables.settings.length !== 1 || !tables.users.some(u => u.role === 'admin' && !u.disabled && !u.must_change)) fail(400, '备份缺少系统设置或可登录的管理员')
  return { format: 'qiye-backup-v1', createdAt: input.createdAt, tables }
}

export async function writeBackup(store: Store, backup: Backup, checkpoint?: Checkpoint) {
  store.run('DELETE FROM sessions')
  store.run('DELETE FROM icon_jobs')
  for (const t of [...backupTables].reverse()) store.run('DELETE FROM ' + t)
  const total = backupTables.reduce((n, t) => n + backup.tables[t].length, 0)
  let processed = 0
  for (const t of backupTables) {
    const columns = store.all('PRAGMA table_info(' + t + ')').map(x => String(x.name))
    const statement = store.db.prepare('INSERT INTO ' + t + '(' + columns.join(',') + ') VALUES(' + columns.map(() => '?').join(',') + ')')
    for (const row of backup.tables[t]) {
      statement.run(...columns.map(k => row[k] ?? (t === 'users' && k === 'nickname' ? '' : null)))
      if (++processed % 200 === 0) await checkpoint?.(processed, total)
    }
  }
  if (store.all('PRAGMA foreign_key_check').length) fail(400, '备份关联不完整')
}
