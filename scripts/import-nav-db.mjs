import { DatabaseSync, backup } from 'node:sqlite'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

const [source, undoFile] = process.argv.slice(2)
if (!source || !undoFile) throw Error('用法: node scripts/import-nav-db.mjs <nav.json> <撤回清单.json>')
const input = JSON.parse(readFileSync(source, 'utf8').replace(/^\uFEFF/, ''))
const undo = JSON.parse(readFileSync(undoFile, 'utf8'))
if (!Array.isArray(input.db) || !Array.isArray(undo.ids)) throw Error('数据格式无效')
const db = new DatabaseSync('.data/qiye.sqlite')
db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000')
mkdirSync('backups', { recursive: true })
const stamp = Date.now(), backupPath = `backups/before-direct-import-${stamp}.sqlite`
await backup(db, backupPath)
db.exec('BEGIN IMMEDIATE')
try {
  const users = db.prepare('SELECT id FROM users WHERE role=?').all('admin')
  if (users.length !== 1) throw Error('无法唯一确定导入所有者')
  const owner = users[0].id
  const cats = db.prepare('SELECT * FROM categories').all()
  const links = db.prepare('SELECT * FROM links').all()
  const ids = new Set(undo.ids)
  const old = links.filter(x => ids.has(x.id)).map(x => ({ ...x, value: JSON.parse(x.data) }))
  if (old.length !== ids.size || old.some(x => x.owner_id !== owner || !x.value.deletedAt)) throw Error('撤回批次已变化，停止导入')
  const remaining = new Set(old.map(x => x.id)), usedCats = new Set(), visibility = new Map()
  const stats = { categories: 0, publicLinks: 0, privateLinks: 0, tags: 0 }
  const tagNames = new Map((input.tag || []).map(x => [x.id, x.name]))
  function walk(nodes, parent = null, privateParent = false, depth = 1) {
    if (depth > 4) throw Error('分类层级超过预期')
    nodes.forEach((node, position) => {
      const isPrivate = privateParent || node.ownVisible === true
      const priority = Number.isFinite(node.index) ? node.index : position + 100
      if (Array.isArray(node.nav)) {
        node = { ...node, title: node.title || '未命名分类' }
        const candidates = cats.filter(c => c.parent_id === parent && c.name === node.title && (c.owner_id === owner || c.owner_id === null))
        if (candidates.length > 1) throw Error(`无法唯一匹配分类: ${node.title}`)
        let cat = candidates[0]
        if (!cat) {
          cat = { id: randomUUID(), name: node.title, parent_id: parent, owner_id: isPrivate ? owner : null, priority }
          db.prepare('INSERT INTO categories(id,name,parent_id,owner_id,priority) VALUES(?,?,?,?,?)').run(cat.id,cat.name,parent,cat.owner_id,priority)
          cats.push(cat)
        }
        if (usedCats.has(cat.id)) throw Error('源分类路径重复')
        usedCats.add(cat.id); visibility.set(cat.id, isPrivate)
        if (links.some(x => x.category_id === cat.id && !ids.has(x.id))) throw Error('分类含有批次外链接，停止修改归属')
        db.prepare('UPDATE categories SET owner_id=?,priority=? WHERE id=?').run(isPrivate ? owner : null, priority, cat.id)
        stats.categories++
        walk(node.nav, cat.id, isPrivate, depth + 1)
        return
      }
      if (!parent) throw Error('链接缺少分类')
      const name = String(node.name || node.url).trim().slice(0,150), url = String(node.url).trim()
      const match = old.find(x => remaining.has(x.id) && x.category_id === parent && x.value.name === name && x.value.url === url)
      if (!match) throw Error(`找不到已撤回链接: ${name}`)
      remaining.delete(match.id)
      const tags = [...new Set((node.tags || []).map(t => tagNames.get(t.id)).filter(Boolean))]
      for (const name of tags) {
        if (!db.prepare('SELECT id FROM tags WHERE owner_id=? AND name=?').get(owner,name)) {
          db.prepare('INSERT INTO tags VALUES(?,?,?)').run(randomUUID(),owner,name); stats.tags++
        }
      }
      const icon = /^https?:\/\//i.test(node.icon || '') && node.icon.length <= 4096 ? node.icon : 'preset:globe'
      const value = { ...match.value, name, url, icon, description: String(node.desc || '').trim().slice(0,2000), public: !isPrivate, status: 'approved', reason: '', priority, tags, deletedAt: null, updatedAt: stamp, sourceNav: node }
      db.prepare('UPDATE links SET data=? WHERE id=?').run(JSON.stringify(value),match.id)
      stats[isPrivate ? 'privateLinks' : 'publicLinks']++
    })
  }
  walk(input.db)
  if (remaining.size) throw Error(`有 ${remaining.size} 条撤回记录未匹配`)
  for (const c of cats.filter(c => usedCats.has(c.id))) {
    if (cats.some(child => child.parent_id === c.id && !usedCats.has(child.id))) throw Error('分类含有批次外子分类')
  }
  if (db.prepare('PRAGMA foreign_key_check').all().length) throw Error('数据库关联校验失败')
  const result = db.prepare('SELECT * FROM links').all().map(x => ({...x,value:JSON.parse(x.data)}))
  const finalCats = db.prepare('SELECT * FROM categories').all()
  for (const x of result.filter(x => ids.has(x.id))) {
    const c = finalCats.find(c => c.id === x.category_id)
    if (x.value.deletedAt || x.value.public !== (c.owner_id === null)) throw Error('公私有校验失败')
  }
  stats.activeLinks = result.filter(x => !x.value.deletedAt).length
  stats.originalLinksPreserved = links.filter(x => !ids.has(x.id)).every(x => result.find(y => y.id === x.id)?.data === x.data)
  if (!stats.originalLinksPreserved) throw Error('原有链接发生变化')
  const report = { backup: backupPath, ...stats }
  writeFileSync(`backups/direct-import-${stamp}.json`, JSON.stringify(report,null,2))
  db.exec('COMMIT')
  console.log(JSON.stringify(report,null,2))
} catch (error) { db.exec('ROLLBACK'); throw error }
finally { db.close() }
