import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { useSchema } from '../lib/schema'
import { todayUtc, safeSearch } from '../lib/utils'
import { audit } from '../lib/audit'
import { Banner, Empty, Spinner, Thumb } from '../ui/kit'

// RULE: one wallpaper per UTC calendar day. The database enforces it (UNIQUE feature_date).
export default function Daily() {
  const schema = useSchema()
  const [rows, setRows] = useState(null)
  const [msg, setMsg] = useState('')
  const [date, setDate] = useState(todayUtc())
  const [q, setQ] = useState('')
  const [results, setResults] = useState([])
  const [picked, setPicked] = useState(null)
  const today = todayUtc()

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('daily_wallpapers').select('id, feature_date, wallpaper_id, wallpapers(id,name,thumbnail_url,media_url,published)').order('feature_date', { ascending: false }).limit(200)
    if (error) return setMsg(error.message)
    setRows(data)
  }, [])
  useEffect(() => { if (schema.v3) load() }, [schema.v3, load])

  useEffect(() => {
    const t = setTimeout(async () => {
      const s = safeSearch(q)
      let query = supabase.from('wallpapers').select('id,name,thumbnail_url,media_url').eq('published', true).order('created_at', { ascending: false }).limit(12)
      if (s) query = query.ilike('name', '%' + s + '%')
      const { data } = await query
      setResults(data || [])
    }, 300)
    return () => clearTimeout(t)
  }, [q])

  if (!schema.v3) return <Banner kind="warn">Wallpaper of the Day needs <code>003_discovery.sql</code> to be applied first.</Banner>
  if (!rows) return msg ? <p className="err">{msg}</p> : <Spinner />

  const existing = rows.find((r) => r.feature_date === date)

  async function schedule() {
    if (!picked) return setMsg('Pick a wallpaper first')
    if (date < today) return setMsg('You cannot schedule a date in the past')
    const { data: { user } } = await supabase.auth.getUser()
    let res
    if (existing) res = await supabase.from('daily_wallpapers').update({ wallpaper_id: picked.id }).eq('id', existing.id)
    else res = await supabase.from('daily_wallpapers').insert({ feature_date: date, wallpaper_id: picked.id, created_by: user?.id })
    if (res.error) return setMsg(/duplicate|unique/i.test(res.error.message) ? 'That date already has a wallpaper — refresh and edit it' : res.error.message)
    await audit(existing ? 'edit_daily' : 'schedule_daily', 'daily', date, { wallpaper: picked.id })
    setMsg(''); setPicked(null); load()
  }

  async function cancel(r) {
    if (!window.confirm('Cancel the schedule for ' + r.feature_date + '?')) return
    const { error } = await supabase.from('daily_wallpapers').delete().eq('id', r.id)
    if (error) return setMsg(error.message)
    await audit('cancel_daily', 'daily', r.feature_date)
    load()
  }

  const upcoming = rows.filter((r) => r.feature_date >= today).sort((a, b) => a.feature_date.localeCompare(b.feature_date))
  const past = rows.filter((r) => r.feature_date < today)
  const todayRow = rows.find((r) => r.feature_date === today)

  return (
    <div>
      <h2>Daily Wallpaper</h2>
      <p className="muted small">The day changes at 00:00 UTC for everyone, regardless of phone time zone. Today (UTC) is <b>{today}</b>. If no wallpaper is scheduled for today, the app simply hides the section.</p>
      {!todayRow && <Banner kind="warn">Nothing is scheduled for today — the “Wallpaper of the Day” section is hidden in the app.</Banner>}
      <div className="card form">
        <label className="muted small">Date</label>
        <input type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
        {existing && <p className="small err">This date already has “{existing.wallpapers?.name}”. Saving will replace it.</p>}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search published wallpapers…" />
        <div className="picker">
          {results.map((w) => (
            <button key={w.id} className={'plain pick' + (picked?.id === w.id ? ' sel' : '')} onClick={() => setPicked(w)} title={w.name}><Thumb w={w} size="sm" /><span className="small">{w.name}</span></button>
          ))}
        </div>
        {picked && <p className="small">Selected: <b>{picked.name}</b></p>}
        {msg && <p className="err">{msg}</p>}
        <button className="btn gold" onClick={schedule}>{existing ? 'Replace schedule' : 'Schedule'}</button>
      </div>

      <h3>Upcoming &amp; today</h3>
      {upcoming.length === 0 ? <Empty>Nothing scheduled.</Empty> : upcoming.map((r) => <Row key={r.id} r={r} today={today} onCancel={cancel} />)}
      <h3>Past selections</h3>
      {past.length === 0 ? <Empty>No past selections yet.</Empty> : past.map((r) => <Row key={r.id} r={r} today={today} />)}
    </div>
  )
}

function Row({ r, today, onCancel }) {
  return (
    <div className="card row between">
      <div className="row"><Thumb w={r.wallpapers || {}} size="sm" /><div><strong>{r.wallpapers?.name || 'Deleted wallpaper'}</strong><div className="muted small">{r.feature_date}{r.feature_date === today ? ' · today' : ''}{r.wallpapers && !r.wallpapers.published ? ' · unpublished (hidden in app)' : ''}</div></div></div>
      {onCancel && <button className="btn small danger" onClick={() => onCancel(r)}>Cancel</button>}
    </div>
  )
}
