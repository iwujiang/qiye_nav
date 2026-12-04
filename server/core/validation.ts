import { fail } from './errors.ts'

export const genericIcons = ['globe', 'code', 'book', 'tool', 'design', 'star', 'folder', 'link']
export const themes = ['clean', 'tech', 'warm']
export const cards = ['classic', 'outline', 'soft', 'stripe', 'poster', 'compact', 'bookmark']

export function validUrl(url: string) {
  if (typeof url !== 'string' || !/^[a-z][a-z0-9+.-]*:/i.test(url) || /^(javascript|data|vbscript|file|blob|about):/i.test(url)) return false
  try { const u = new URL(url); return !['http:', 'https:'].includes(u.protocol) || !!u.hostname } catch { return false }
}
export function validIcon(icon: unknown): icon is string {
  if (typeof icon !== 'string' || icon.length > 4096) return false
  if (!icon || (icon.startsWith('preset:') && genericIcons.includes(icon.slice(7)))) return true
  try { return ['http:', 'https:'].includes(new URL(icon).protocol) } catch { return false }
}
export function validText(value: unknown, max: number, empty = false): value is string {
  return typeof value === 'string' && value.length <= max && (empty || !!value.trim())
}
export function validateLinkFields(link: Record<string, any>) {
  if (!validText(link.name, 150) || !validText(link.url, 4096) || !validUrl(link.url)) fail(400, '链接名称或网址无效')
  if (!validText(link.description ?? '', 2000, true) || !validIcon(link.icon ?? '')) fail(400, '链接描述或图标无效')
  if (!Array.isArray(link.tags) || link.tags.some((t: unknown) => !validText(t, 30) || /\s/.test(String(t)))) fail(400, '链接标签无效')
  if (!Number.isFinite(link.priority)) fail(400, '链接优先级无效')
}
export function validatePreferences(value: Record<string, any>) {
  if (!themes.includes(value.theme) || !/^#[a-f\d]{6}$/i.test(value.primary) || !cards.includes(value.card) || !validText(value.engine, 40)) fail(400, '外观设置无效')
}
export function validateSettings(value: Record<string, any>) {
  if (!validText(value.name, 40) || !validText(value.tagline, 150, true) || !Number.isInteger(value.maxDepth) || value.maxDepth < 1 || value.maxDepth > 20 || !themes.includes(value.defaultTheme)) fail(400, '系统配置无效')
  if (!Array.isArray(value.engines) || !validText(value.defaultEngine, 40)) fail(400, '搜索引擎配置无效')
  const ids = new Set<string>()
  for (const engine of value.engines) {
    if (!engine || !validText(engine.id, 40) || ids.has(engine.id) || !validText(engine.name, 30) || typeof engine.enabled !== 'boolean' || !validText(engine.url, 4096) || !engine.url.includes('{query}') || !/^https?:\/\//i.test(engine.url) || !validUrl(engine.url)) fail(400, '搜索引擎配置无效或标识重复')
    ids.add(engine.id)
  }
  if (value.defaultEngine !== 'local' && !value.engines.some((e: any) => e.id === value.defaultEngine && e.enabled)) fail(400, '默认搜索引擎不存在或已禁用')
}
