import type { Store } from './store.ts'
import type { Link, User } from '../../shared/types.ts'
import { fail } from './errors.ts'

export interface LinkQuery { scope?: string; mode?: string; query?: string; categories?: string; tag?: string; status?: string; page?: number | string; size?: number | string }
function scopeWhere(store: Store, actor: User, admin: boolean) {
  if (admin) store.requireAdmin(actor)
  return { sql: admin ? '1=1' : 'l.owner_id=?', args: admin ? [] as any[] : [actor.id] }
}
export function linkCounts(store: Store, actor: User, admin: boolean) {
  const scope = scopeWhere(store, actor, admin)
  const row=store.one(`SELECT
   COALESCE(SUM(CASE WHEN COALESCE(json_extract(data,'$.deletedAt'),0)=0 THEN 1 ELSE 0 END),0) AS active,
   COALESCE(SUM(CASE WHEN COALESCE(json_extract(data,'$.deletedAt'),0)=0 AND json_extract(data,'$.public')=1 AND json_extract(data,'$.status')!='rejected' THEN 1 ELSE 0 END),0) AS public,
   COALESCE(SUM(CASE WHEN COALESCE(json_extract(data,'$.deletedAt'),0)=0 AND json_extract(data,'$.pinned')=1 THEN 1 ELSE 0 END),0) AS pinned,
   COALESCE(SUM(CASE WHEN json_extract(data,'$.deletedAt')>0 THEN 1 ELSE 0 END),0) AS trash,
   COALESCE(SUM(CASE WHEN COALESCE(json_extract(data,'$.deletedAt'),0)=0 AND json_extract(data,'$.public')=1 AND json_extract(data,'$.status')='pending' THEN 1 ELSE 0 END),0) AS pending
   FROM links l WHERE ${scope.sql}`,...scope.args)!
  const result={active:Number(row.active),public:Number(row.public),private:Number(row.active)-Number(row.public),pinned:Number(row.pinned),trash:Number(row.trash),pending:Number(row.pending)}

  return result
}
export function listLinks(store: Store, actor: User, query: LinkQuery) {
  const scope = scopeWhere(store, actor, query.scope === 'admin')
  const mode = query.mode || 'links', page = Number(query.page || 1), size = Number(query.size || 10)
  if (!['links', 'trash', 'review'].includes(mode) || mode === 'review' && query.scope !== 'admin' || !Number.isInteger(page) || page < 1 || ![10, 20, 50].includes(size)) fail(400, '无效的列表参数')
  const where = [scope.sql, `COALESCE(json_extract(l.data,'$.deletedAt'),0)${mode === 'trash' ? '>0' : '=0'}`], args = [...scope.args]
  if (mode === 'review') {
    where.push("json_extract(l.data,'$.public')=1")
    if (query.status && query.status !== 'all') { where.push("json_extract(l.data,'$.status')=?"); args.push(query.status) }
  }
  const categories = (query.categories || '').split(',').filter(Boolean)
  if (categories.length) { where.push('l.category_id IN (' + categories.map(() => '?').join(',') + ')'); args.push(...categories) }
  if (query.tag) { where.push("EXISTS(SELECT 1 FROM json_each(l.data,'$.tags') WHERE value=?)"); args.push(query.tag) }
  if (query.query?.trim()) {
    where.push("instr(lower(COALESCE(json_extract(l.data,'$.name'),'')||' '||COALESCE(json_extract(l.data,'$.description'),'')||' '||COALESCE(json_extract(l.data,'$.url'),'')||' '||COALESCE((SELECT group_concat(value,' ') FROM json_each(l.data,'$.tags')),'')),?)>0")
    args.push(query.query.trim().toLowerCase())
  }
  const clause = where.join(' AND '), total = Number(store.one('SELECT COUNT(*) AS n FROM links l WHERE ' + clause, ...args)!.n)
  const current = Math.min(page, Math.max(1, Math.ceil(total / size)))
  const rows = store.all(`SELECT l.*,u.username FROM links l JOIN users u ON u.id=l.owner_id WHERE ${clause} ORDER BY CASE WHEN json_extract(l.data,'$.public')=1 AND json_extract(l.data,'$.status')!='rejected' THEN 0 ELSE 1 END,CAST(json_extract(l.data,'$.priority') AS REAL),json_extract(l.data,'$.createdAt'),l.id LIMIT ? OFFSET ?`, ...args, size, (current - 1) * size)
  const items: Link[] = rows.map(x => ({ ...JSON.parse(x.data), id: x.id, ownerId: x.owner_id, categoryId: x.category_id, ownerName: x.username }))
  return { items, total, page: current }
}

export function reorderPins(store: Store, actor: User, ids: unknown) {
  if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== 'string') || new Set(ids).size !== ids.length) fail(400, '无效的常用顺序')
  return store.transaction(() => {
    const map = new Map(store.links().map(x => [x.id, x]))
    const items = ids.map(id => map.get(id))
    if (items.some(x => !x || x.ownerId !== actor.id || x.deletedAt || !x.pinned)) fail(403, '仅可调整自己的有效常用链接')
    items.forEach((x, index) => store.writeLink({ ...x!, pinPriority: 100 + index }))
    return { ok: true }
  })
}

export function moveLink(store: Store, actor: User, id: string, targetId: string, admin = false) {
  if(admin)store.requireAdmin(actor)
  return store.transaction(() => {
    const links = store.links(), source = links.find(x => x.id === id), target = links.find(x => x.id === targetId)
    if (!source || !target || source.deletedAt || target.deletedAt || source.categoryId !== target.categoryId || source.public !== target.public) fail(400, '只能在同分类同可见性组内排序')
    if(!admin&&(source.ownerId!==actor.id||target.ownerId!==actor.id||source.public&&actor.role!=='admin'))fail(403,'只能调整自己的私有排序')
    const group = links.filter(x => !x.deletedAt && x.categoryId === target.categoryId && x.public === target.public && (admin||x.ownerId===actor.id)).sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    group.splice(group.findIndex(x => x.id === id), 1)
    group.splice(group.findIndex(x => x.id === targetId), 0, source)
    group.forEach((x, index) => store.writeLink({ ...x, priority: 100 + index }))
    return { ok: true }
  })
}
