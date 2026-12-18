import { createContext, useContext } from 'react'
import { supabase } from '../supabase'
import { isMissingSchema } from './utils'

export const SchemaContext = createContext({ admin: 'unknown', v2: false, v3: false, v4: false })
export const useSchema = () => useContext(SchemaContext)

// Finds out which backend migrations are present, so the admin can explain
// exactly what is missing instead of failing with cryptic errors.
export async function detectSchema() {
  const out = { admin: 'unknown', v2: false, v3: false, v4: false }
  const a = await supabase.rpc('is_admin')
  if (a.error) out.admin = isMissingSchema(a.error) ? 'legacy' : 'error'
  else out.admin = a.data === true ? 'admin' : 'denied'
  const v2 = await supabase.from('wallpapers').select('views,is_amoled,search_text').limit(1)
  out.v2 = !v2.error
  const v3 = await supabase.from('collections').select('id').limit(1)
  out.v3 = !v3.error
  const v4 = await supabase.from('legal_pages').select('slug').limit(1)
  out.v4 = !v4.error
  return out
}

// Read every row of a table in pages of 1000 (PostgREST default max).
export async function fetchAll(table, columns, build) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    let q = supabase.from(table).select(columns).range(from, from + 999)
    if (build) q = build(q)
    const { data, error } = await q
    if (error) throw error
    rows.push(...data)
    if (data.length < 1000) break
  }
  return rows
}
