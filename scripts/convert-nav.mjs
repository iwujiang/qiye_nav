import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const [source, target = 'imports/nav-bookmarks.html'] = process.argv.slice(2)
if (!source) throw new Error('用法: node scripts/convert-nav.mjs <nav.json路径> [输出HTML路径]')
const data = JSON.parse(readFileSync(source, 'utf8').replace(/^\uFEFF/, ''))
if (!Array.isArray(data.db)) throw new Error('源文件必须包含 db 数组')
const escape = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
let count = 0
const skipped = []
function branch(nodes) {
  return nodes.map(node => {
    if (!node || typeof node !== 'object') throw new Error('分类或链接节点格式无效')
    if (Array.isArray(node.nav)) {
      return `<DT><H3>${escape(node.title || '未命名分类')}</H3>\n<DL><p>\n${branch(node.nav)}</DL><p>\n`
    }
    const url = typeof node.url === 'string' ? node.url : ''
    let valid = /^[a-z][a-z0-9+.-]*:/i.test(url) && !/^(javascript|data|vbscript|file|blob|about):/i.test(url)
    try { const parsed = new URL(url); valid = valid && (!['http:', 'https:'].includes(parsed.protocol) || !!parsed.hostname) } catch { valid = false }
    if (!valid) { skipped.push({ id: node.id, name: node.name, url }); return '' }
    count++
    return `<DT><A HREF="${escape(url)}">${escape(node.name || url)}</A>\n`
  }).join('')
}
const html = '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>导航书签</TITLE>\n<H1>导航书签</H1>\n<DL><p>\n' + branch(data.db) + '</DL><p>\n'
if (count > 10000 || Buffer.byteLength(html) > 5 * 1024 * 1024) throw new Error('转换结果超出项目单次导入限制（10000条 / 5MB）')
const output = resolve(target)
mkdirSync(dirname(output), { recursive: true })
writeFileSync(output, html, 'utf8')
console.log(JSON.stringify({ output, count, bytes: Buffer.byteLength(html), skipped }, null, 2))
