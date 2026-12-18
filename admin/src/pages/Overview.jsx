import { useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { fetchAll, useSchema } from '../lib/schema'
import { mb, FREE_LIMIT, fmtDate } from '../lib/utils'
import { StatCard, Spinner, Thumb } from '../ui/kit'

// Every number here comes from a real query. If something is not tracked yet it says "Not available".
export default function Overview({ go }) {
  const schema = useSchema()
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const cols = schema.v2
          ? 'id,name,type,published,downloads,views,applies,favorites_count,file_size_bytes,created_at,thumbnail_url,media_url'
          : 'id,name,type,published,downloads,file_size_bytes,created_at,thumbnail_url,media_url'
        const walls = await fetchAll('wallpapers', cols)
        let openReports = null
        if (schema.v2) {
          const r = await supabase.from('wallpaper_reports').select('id', { count: 'exact', head: true }).eq('status', 'open')
          if (!r.error) openReports = r.count
        }
        if (alive) setD({ walls, openReports })
      } catch (e) {
        if (alive) setErr(e.message || String(e))
      }
    })()
    return () => { alive = false }
  }, [schema.v2])

  if (err) return <p className="err">{err}</p>
  if (!d) return <Spinner />

  const { walls } = d
  const sum = (k) => walls.reduce((s, w) => s + (w[k] || 0), 0)
  const published = walls.filter((w) => w.published).length
  const live = walls.filter((w) => w.type === 'live').length
  const used = sum('file_size_bytes')
  const pct = Math.min(100, (used / FREE_LIMIT) * 100)
  const weekAgo = Date.now() - 7 * 864e5
  const recent = walls.filter((w) => new Date(w.created_at).getTime() > weekAgo)
  const latest = walls.slice().sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 6)

  return (
    <div>
      <h2>Overview</h2>
      <div className="stats">
        <StatCard label="Total wallpapers" value={walls.length} />
        <StatCard label="Published" value={published} />
        <StatCard label="Unpublished (drafts)" value={walls.length - published} />
        <StatCard label="Static" value={walls.length - live} />
        <StatCard label="Live" value={live} />
        <StatCard label="Total downloads" value={sum('downloads')} />
        <StatCard label="Total applies" value={schema.v2 ? sum('applies') : null} hint={schema.v2 ? 'counted from app version with analytics' : 'needs migration 002'} />
        <StatCard label="Total views" value={schema.v2 ? sum('views') : null} />
        <StatCard label="Favorites (cloud count)" value={schema.v2 ? sum('favorites_count') : null} hint="favorites are stored on devices; this counts anonymous favorite events" />
        <StatCard label="Open reports" value={d.openReports} />
        <StatCard label="Added in last 7 days" value={recent.length} />
      </div>

      <div className="card">
        <div className="row between"><span>Storage used (approx, from recorded file sizes)</span><span>{mb(used)} / {mb(FREE_LIMIT)}</span></div>
        <div className="bar"><div style={{ width: pct + '%' }} /></div>
        <p className="muted small">Only files uploaded through this admin are counted. The exact figure is in Supabase → Storage.</p>
      </div>

      <h3>Latest uploads</h3>
      {latest.length === 0 ? (
        <div className="card muted">No wallpapers yet. Open <button className="link" onClick={() => go('upload')}>Upload</button> to add the first one.</div>
      ) : latest.map((w) => (
        <div className="card row" key={w.id}>
          <Thumb w={w} size="sm" />
          <div className="grow"><strong>{w.name}</strong><div className="muted small">{w.type === 'live' ? 'Live' : 'Static'} · {w.published ? 'Published' : 'Draft'} · {fmtDate(w.created_at)}</div></div>
        </div>
      ))}
    </div>
  )
}
