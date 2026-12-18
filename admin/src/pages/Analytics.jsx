import { useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { useSchema } from '../lib/schema'
import { Banner, Empty, Spinner } from '../ui/kit'

const RANGES = [['7', 'Last 7 days (popular this week)'], ['30', 'Last 30 days (popular this month)'], ['90', 'Last 90 days'], ['custom', 'Custom range']]
const iso = (d) => d.toISOString().slice(0, 10)

// Shows ONLY what was recorded in wallpaper_events. No demo numbers.
export default function Analytics() {
  const schema = useSchema()
  const [range, setRange] = useState('7')
  const [from, setFrom] = useState(iso(new Date(Date.now() - 7 * 864e5)))
  const [to, setTo] = useState(iso(new Date()))
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!schema.v3) return
    let alive = true
    setData(null); setErr('')
    let f, t
    if (range === 'custom') { f = new Date(from + 'T00:00:00Z'); t = new Date(to + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + 1) }
    else { t = new Date(); t.setUTCDate(t.getUTCDate() + 1); t.setUTCHours(0, 0, 0, 0); f = new Date(t.getTime() - Number(range) * 864e5) }
    supabase.rpc('admin_analytics', { p_from: f.toISOString(), p_to: t.toISOString() }).then(({ data, error }) => {
      if (!alive) return
      if (error) setErr(error.message); else setData(data)
    })
    return () => { alive = false }
  }, [range, from, to, schema.v3])

  if (!schema.v3) return <Banner kind="warn">Analytics need migrations <code>002_foundation.sql</code> and <code>003_discovery.sql</code>.</Banner>

  const totals = data?.totals || {}
  const empty = data && Object.keys(totals).length === 0
  const maxDay = data ? Math.max(1, ...data.daily.map((d) => Math.max(d.view, d.download, d.apply))) : 1

  return (
    <div>
      <h2>Analytics</h2>
      <div className="card row wrap-btn">
        <select value={range} onChange={(e) => setRange(e.target.value)}>{RANGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {range === 'custom' && <><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></>}
      </div>
      <p className="muted small">Views, downloads and applies are counted separately. Each event has a unique id, so repeated sends are ignored. No personal data (no user id, IP or device id) is stored. Only app versions that include analytics send events.</p>
      {err && <p className="err">{err}</p>}
      {!data && !err && <Spinner />}
      {empty && <Empty>No events recorded in this period yet.</Empty>}
      {data && !empty && <>
        <div className="stats">
          {[['view', 'Views'], ['download', 'Downloads'], ['apply', 'Applies'], ['favorite', 'Favorites'], ['unfavorite', 'Un-favorites'], ['share', 'Shares']].map(([k, l]) => (
            <div className="stat" key={k}><div className="stat-v">{totals[k] || 0}</div><div className="stat-l">{l}</div></div>
          ))}
        </div>
        <h3>Per day (UTC)</h3>
        <div className="card chart">
          {data.daily.map((d) => (
            <div className="chart-col" key={d.day} title={d.day + ': ' + d.view + ' views, ' + d.download + ' downloads, ' + d.apply + ' applies'}>
              <div className="bars">
                <div className="b v" style={{ height: (d.view / maxDay) * 100 + '%' }} />
                <div className="b d" style={{ height: (d.download / maxDay) * 100 + '%' }} />
                <div className="b a" style={{ height: (d.apply / maxDay) * 100 + '%' }} />
              </div>
              <div className="lbl">{d.day.slice(5)}</div>
            </div>
          ))}
        </div>
        <p className="muted small"><span className="dot v" /> views <span className="dot d" /> downloads <span className="dot a" /> applies</p>
        <TopList title="Most viewed" rows={data.top_viewed} />
        <TopList title="Most downloaded" rows={data.top_downloaded} />
        <TopList title="Most applied" rows={data.top_applied} />
        <h3>Category performance</h3>
        {data.categories.length === 0 ? <Empty>No data.</Empty> : (
          <div className="card"><table className="meta"><thead><tr><th>Category</th><th>Views</th><th>Downloads</th><th>Applies</th></tr></thead>
            <tbody>{data.categories.map((c) => <tr key={c.category}><td>{c.category}</td><td>{c.view}</td><td>{c.download}</td><td>{c.apply}</td></tr>)}</tbody></table></div>
        )}
      </>}
    </div>
  )
}

function TopList({ title, rows }) {
  return (
    <>
      <h3>{title}</h3>
      {rows.length === 0 ? <Empty>No data.</Empty> : (
        <div className="card">{rows.map((r, i) => <div className="row between small" key={r.id}><span>{i + 1}. {r.name}</span><b>{r.count}</b></div>)}</div>
      )}
    </>
  )
}
