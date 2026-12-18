import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { useSchema } from '../lib/schema'
import { fmtDate } from '../lib/utils'
import { audit } from '../lib/audit'
import { Banner, Empty, Spinner, Thumb } from '../ui/kit'

const REASONS = { broken: 'Broken / not loading', inappropriate: 'Inappropriate', copyright: 'Copyright concern', other: 'Other' }

// Reports are only ever reviewed by a human. Nothing is deleted automatically.
export default function Reports() {
  const schema = useSchema()
  const [status, setStatus] = useState('open')
  const [rows, setRows] = useState(null)
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    setRows(null)
    const { data, error } = await supabase.from('wallpaper_reports')
      .select('*, wallpapers(id,name,thumbnail_url,media_url,published)')
      .eq('status', status).order('created_at', { ascending: false }).limit(100)
    if (error) return setMsg(error.message)
    setMsg(''); setRows(data)
  }, [status])
  useEffect(() => { if (schema.v2) load() }, [schema.v2, load])

  if (!schema.v2) return <Banner kind="warn">Reports need <code>002_foundation.sql</code> to be applied first.</Banner>

  async function setReport(r, next) {
    const note = window.prompt('Optional note for the record:', r.admin_note || '')
    if (note === null) return
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase.from('wallpaper_reports').update({ status: next, admin_note: note || null, reviewed_at: new Date().toISOString(), reviewed_by: user?.id }).eq('id', r.id)
    if (error) return setMsg(error.message)
    await audit('report_' + next, 'report', r.id, { wallpaper: r.wallpaper_id })
    load()
  }

  async function unpublish(r) {
    if (!window.confirm('Unpublish "' + r.wallpapers?.name + '"? It will disappear from the app but is NOT deleted.')) return
    const { error } = await supabase.from('wallpapers').update({ published: false }).eq('id', r.wallpaper_id)
    if (error) return setMsg(error.message)
    await audit('unpublish_from_report', 'wallpaper', r.wallpaper_id, { report: r.id })
    load()
  }

  return (
    <div>
      <h2>Reports</h2>
      <div className="card row wrap-btn">
        {['open', 'resolved', 'dismissed'].map((s) => <button key={s} className={'btn small' + (status === s ? ' gold' : '')} onClick={() => setStatus(s)}>{s[0].toUpperCase() + s.slice(1)}</button>)}
      </div>
      {msg && <p className="err">{msg}</p>}
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty>No {status} reports.</Empty> : rows.map((r) => (
        <div className="card" key={r.id}>
          <div className="row">
            <Thumb w={r.wallpapers || {}} />
            <div className="grow">
              <strong>{r.wallpapers?.name || 'Wallpaper'}</strong> {r.wallpapers && !r.wallpapers.published && <span className="tag">Unpublished</span>}
              <div className="small"><span className="tag on">{REASONS[r.reason] || r.reason}</span></div>
              {r.details && <p className="small">“{r.details}”</p>}
              <div className="muted small">Reported {fmtDate(r.created_at)}{r.reviewed_at ? ' · reviewed ' + fmtDate(r.reviewed_at) : ''}</div>
              {r.admin_note && <div className="muted small">Note: {r.admin_note}</div>}
            </div>
          </div>
          {status === 'open' && (
            <div className="row wrap-btn">
              <button className="btn small gold" onClick={() => setReport(r, 'resolved')}>Resolve</button>
              <button className="btn small" onClick={() => setReport(r, 'dismissed')}>Dismiss</button>
              {r.wallpapers?.published && <button className="btn small danger" onClick={() => unpublish(r)}>Unpublish wallpaper</button>}
            </div>
          )}
          {status !== 'open' && <div className="row"><button className="btn small" onClick={() => setReport(r, 'open')}>Re-open</button></div>}
        </div>
      ))}
    </div>
  )
}
