import { useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { useSchema } from '../lib/schema'
import { fmtDate } from '../lib/utils'
import { audit } from '../lib/audit'
import { Banner, Empty, MoveButtons, Spinner } from '../ui/kit'

// Must match the section ids understood by the Android app (HomeSections.kt).
export const DEFAULT_SECTIONS = [
  ['featured', 'Featured banner'],
  ['daily', 'Wallpaper of the Day'],
  ['categories', 'Browse categories'],
  ['collections', 'Curated collections'],
  ['trending', 'Trending now'],
  ['popular_week', 'Popular this week'],
  ['recent', 'Recently added'],
  ['static', 'Static wallpapers'],
  ['live', 'Live wallpapers'],
  ['amoled', 'AMOLED / true black'],
  ['hd', 'HD / 4K'],
  ['discover', 'Random discovery']
].map(([id, title]) => ({ id, title, enabled: true }))

export default function Settings() {
  const schema = useSchema()
  const [sections, setSections] = useState(null)
  const [saved, setSaved] = useState(false)
  const [msg, setMsg] = useState('')
  const [audits, setAudits] = useState(null)
  const [orphans, setOrphans] = useState(null)

  useEffect(() => {
    if (!schema.v3) return
    supabase.from('app_settings').select('value').eq('key', 'home_sections').maybeSingle().then(({ data, error }) => {
      if (error) return setMsg(error.message)
      const stored = Array.isArray(data?.value) ? data.value : []
      const known = new Map(DEFAULT_SECTIONS.map((s) => [s.id, s]))
      const merged = []
      stored.forEach((s) => { if (known.has(s.id)) { merged.push({ ...known.get(s.id), enabled: s.enabled !== false }); known.delete(s.id) } })
      known.forEach((s) => merged.push(s))
      setSections(merged)
    })
  }, [schema.v3])

  useEffect(() => {
    if (!schema.v2) return
    supabase.from('admin_audit_log').select('*').order('created_at', { ascending: false }).limit(40).then(({ data }) => setAudits(data || []))
    loadOrphans()
  }, [schema.v2])

  const loadOrphans = () => supabase.from('orphaned_files').select('*').eq('resolved', false).order('created_at', { ascending: false }).then(({ data }) => setOrphans(data || []))

  const move = (a, b) => { const x = sections.slice(); [x[a], x[b]] = [x[b], x[a]]; setSections(x); setSaved(false) }
  const toggle = (i) => { setSections(sections.map((s, k) => (k === i ? { ...s, enabled: !s.enabled } : s))); setSaved(false) }

  async function save() {
    const value = sections.map((s) => ({ id: s.id, enabled: s.enabled }))
    const { error } = await supabase.from('app_settings').upsert({ key: 'home_sections', value, is_public: true, updated_at: new Date().toISOString() })
    if (error) return setMsg(error.message)
    await audit('save_home_sections', 'settings', 'home_sections', { value })
    setMsg(''); setSaved(true)
  }

  async function removeOrphan(o) {
    if (!window.confirm('Delete file "' + o.path + '" from storage now?')) return
    const r = await supabase.storage.from(o.bucket).remove([o.path])
    if (r.error) return setMsg(r.error.message)
    await supabase.from('orphaned_files').update({ resolved: true }).eq('id', o.id)
    await audit('delete_orphan', 'storage', o.path)
    loadOrphans()
  }
  async function resolveOrphan(o) {
    await supabase.from('orphaned_files').update({ resolved: true }).eq('id', o.id)
    loadOrphans()
  }

  return (
    <div>
      <h2>App Settings</h2>
      <h3>Home screen sections</h3>
      {!schema.v3 ? <Banner kind="warn">Needs <code>003_discovery.sql</code>.</Banner> : !sections ? <Spinner /> : (
        <>
          <p className="muted small">Order and visibility of the sections on the app’s Home screen. A section with no real content is hidden automatically even when enabled. Phones pick up changes the next time the app refreshes.</p>
          {sections.map((s, i) => (
            <div className="card row between" key={s.id}>
              <label className="row"><input type="checkbox" className="chk" checked={s.enabled} onChange={() => toggle(i)} /> <span>{s.title}</span></label>
              <MoveButtons index={i} count={sections.length} onMove={move} />
            </div>
          ))}
          {msg && <p className="err">{msg}</p>}
          <button className="btn gold" onClick={save}>Save order</button> {saved && <span className="small muted">Saved ✔</span>}
        </>
      )}

      <h3>Orphaned files</h3>
      <p className="muted small">Files that stayed in storage because a cleanup failed. Review them, then delete or mark them resolved.</p>
      {!schema.v2 ? <Banner kind="warn">Needs <code>002_foundation.sql</code>.</Banner> : !orphans ? <Spinner /> : orphans.length === 0 ? <Empty>None. 🎉</Empty> : orphans.map((o) => (
        <div className="card row between" key={o.id}>
          <div><div className="small">{o.path}</div><div className="muted small">{o.reason} · {fmtDate(o.created_at)}</div></div>
          <div className="row"><button className="btn small danger" onClick={() => removeOrphan(o)}>Delete file</button><button className="btn small" onClick={() => resolveOrphan(o)}>Mark resolved</button></div>
        </div>
      ))}

      <h3>Recent admin activity</h3>
      {!schema.v2 ? null : !audits ? <Spinner /> : audits.length === 0 ? <Empty>No activity recorded yet.</Empty> : (
        <div className="card">{audits.map((a) => <div className="small row between" key={a.id}><span>{a.action}{a.target_id ? ' · ' + String(a.target_id).slice(0, 24) : ''}</span><span className="muted">{fmtDate(a.created_at)}</span></div>)}</div>
      )}
    </div>
  )
}
