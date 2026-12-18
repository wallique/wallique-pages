export const MAX_IMG = 10 * 1024 * 1024
export const MAX_VID = 50 * 1024 * 1024
export const IMG_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const FREE_LIMIT = 1024 * 1024 * 1024
export const PAGE_SIZE = 25

export function mb(bytes) {
  return ((bytes || 0) / 1024 / 1024).toFixed(1) + ' MB'
}

export function fmtDate(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  return isNaN(d) ? '—' : d.toLocaleString()
}

export function todayUtc() {
  return new Date().toISOString().slice(0, 10)
}

export function slugify(s) {
  return (s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/

export function parseTags(s) {
  return [...new Set((s || '').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))]
}

// Strip characters that would break a PostgREST or=() filter.
export function safeSearch(s) {
  return (s || '').replace(/[,()*%\\]/g, ' ').trim()
}

export function errText(e) {
  if (!e) return ''
  return e.message || String(e)
}

// 'missing schema' errors from PostgREST / Postgres
export function isMissingSchema(error) {
  if (!error) return false
  const c = error.code || ''
  return ['42P01', '42703', '42883', 'PGRST200', 'PGRST202', 'PGRST204', 'PGRST205'].includes(c)
}
