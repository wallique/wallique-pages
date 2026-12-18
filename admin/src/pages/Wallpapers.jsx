import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabase'
import { useSchema, fetchAll } from '../lib/schema'
import { mb, PAGE_SIZE, safeSearch, parseTags, errText, fmtDate } from '../lib/utils'
import { analyzeImage, videoPoster, videoInfo, extOf, qualityLabel } from '../lib/media'
import { removeFilesSafely, pathFromUrl } from '../lib/storage'
import { audit } from '../lib/audit'
import { Banner, Empty, Modal, Pager, Spinner, Thumb } from '../ui/kit'

const SORTS = {
  newest: ['created_at', false, 'Newest'],
  oldest: ['created_at', true, 'Oldest'],
  title: ['name', true, 'Title A–Z'],
  downloads: ['downloads', false, 'Most downloaded'],
  views: ['views', false, 'Most viewed'],
  applies: ['applies', false, 'Most applied']
}

export default function Wallpapers() {
  const schema = useSchema()
  const [cats, setCats] = useState([])
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [f, setF] = useState({ q: '', type: '', category: '', status: '', sort: 'newest' })
  const [qInput, setQInput] = useState('')
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState('')
  const [sel, setSel] = useState(new Set())
  const [edit, setEdit] = useState(null)
  const [preview, setPreview] = useState(null)
  const [backfill, setBackfill] = useState(null)
  const reqId = useRef(0)

  useEffect(() => {
    supabase.from('categories').select('id,name').order('sort_order').then(({ data }) => setCats(data || []))
  }, [])

  // debounce the search box
  useEffect(() => {
    const t = setTimeout(() => { setF((o) => ({ ...o, q: qInput })); setPage(0) }, 350)
    return () => clearTimeout(t)
  }, [qInput])

  const load = useCallback(async () => {
    const my = ++reqId.current
    setLoading(true)
    let q = supabase.from('wallpapers').select('*', { count: 'exact' })
    const s = safeSearch(f.q)
    if (s) q = q.or('name.ilike.%' + s + '%,description.ilike.%' + s + '%,category.ilike.%' + s + '%')
    if (f.type) q = q.eq('type', f.type)
    if (f.category === '__none') q = q.is('category', null)
    else if (f.category) q = q.eq('category', f.category)
    if (f.status === 'published') q = q.eq('published', true)
    if (f.status === 'draft') q = q.eq('published', false)
    if (f.status === 'featured') q = q.eq('featured', true)
    const [col, asc] = SORTS[f.sort] || SORTS.newest
    q = q.order(col, { ascending: asc }).range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1)
    const { data, error, count } = await q
    if (my !== reqId.current) return
    if (error) setMsg(error.message)
    else { setMsg(''); setRows(data || []); setTotal(count || 0) }
    setLoading(false)
  }, [f, page])

  useEffect(() => { load() }, [load])

  const setFilter = (patch) => { setF((o) => ({ ...o, ...patch })); setPage(0); setSel(new Set()) }
  const toggle = (id) => setSel((o) => { const n = new Set(o); n.has(id) ? n.delete(id) : n.add(id); return n })
  const allOnPage = rows.length > 0 && rows.every((w) => sel.has(w.id))
  const selIds = [...sel]

  async function patch(ids, change, action) {
    const { error } = await supabase.from('wallpapers').update(change).in('id', ids)
    if (error) return setMsg(error.message)
    await audit(action, 'wallpaper', ids.join(','), change)
    setMsg('')
    setSel(new Set())
    await load()
  }

  async function removeOne(w) {
    const { error } = await supabase.from('wallpapers').delete().eq('id', w.id)
    if (error) throw error
    // Row is gone first; then files (only if nobody else references them). Failures are logged as orphans.
    const res = await removeFilesSafely([pathFromUrl(w.media_url), pathFromUrl(w.thumbnail_url)], w.id)
    await audit('delete_wallpaper', 'wallpaper', w.id, { name: w.name, ...res })
    return res
  }

  async function del(w) {
    if (!window.confirm('Delete "' + w.name + '"? The database record and its files will be removed. This cannot be undone.')) return
    try {
      const res = await removeOne(w)
      setMsg(res.failed.length ? 'Deleted, but ' + res.failed.length + ' file(s) could not be removed — see App Settings → Orphaned files.' : '')
      await load()
    } catch (e) { setMsg(errText(e)) }
  }

  async function bulkDelete() {
    if (!selIds.length) return
    const typed = window.prompt('You are about to permanently delete ' + selIds.length + ' wallpaper(s).\nType DELETE to confirm.')
    if (typed !== 'DELETE') return
    let failed = 0
    for (const w of rows.filter((r) => sel.has(r.id))) {
      try { const r = await removeOne(w); failed += r.failed.length } catch (e) { setMsg(errText(e)) }
    }
    if (failed) setMsg(failed + ' file(s) could not be removed — see App Settings → Orphaned files.')
    setSel(new Set())
    await load()
  }

  async function bulkCategory(name) {
    if (!name) return
    await patch(selIds, { category: name === '__none' ? null : name }, 'bulk_category')
  }

  // Fill width/height/colours for wallpapers uploaded before these fields existed.
  async function runBackfill() {
    if (!schema.v2) return
    if (!window.confirm('This opens each wallpaper that is missing size/colour data in your browser and measures it. It can take a while. Continue?')) return
    const todo = await fetchAll('wallpapers', 'id,name,type,media_url,thumbnail_url', (q) => q.is('width', null))
    let done = 0, bad = 0
    for (const w of todo) {
      setBackfill('Measuring ' + (done + bad + 1) + ' / ' + todo.length + ' …')
      try {
        let upd
        if (w.type === 'live') {
          const blob = await (await fetch(w.media_url)).blob()
          const file = new File([blob], 'v.mp4', { type: 'video/mp4' })
          const [info, poster] = await Promise.all([videoInfo(file), videoPoster(file)])
          upd = { width: info.width, height: info.height, duration_seconds: info.duration, file_format: 'mp4', media_size_bytes: blob.size, ...poster.colors }
        } else {
          const blob = await (await fetch(w.media_url)).blob()
          const file = new File([blob], 'i.' + (blob.type.split('/')[1] || 'jpg'), { type: blob.type })
          const a = await analyzeImage(file)
          upd = { ...a, file_format: extOf(file) === 'jpeg' ? 'jpg' : extOf(file), media_size_bytes: blob.size }
        }
        const { error } = await supabase.from('wallpapers').update(upd).eq('id', w.id)
        if (error) throw error
        done++
      } catch { bad++ }
    }
    setBackfill(null)
    setMsg('Measured ' + done + ' wallpaper(s)' + (bad ? ', ' + bad + ' could not be read.' : '.'))
    await load()
  }

  return (
    <div>
      <h2>Wallpapers</h2>
      <div className="card filters">
        <input placeholder="Search name, description, category…" value={qInput} onChange={(e) => setQInput(e.target.value)} />
        <div className="row wrap-btn">
          <select value={f.type} onChange={(e) => setFilter({ type: e.target.value })}>
            <option value="">All types</option><option value="static">Static</option><option value="live">Live</option>
          </select>
          <select value={f.category} onChange={(e) => setFilter({ category: e.target.value })}>
            <option value="">All categories</option><option value="__none">No category</option>
            {cats.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
          </select>
          <select value={f.status} onChange={(e) => setFilter({ status: e.target.value })}>
            <option value="">Any status</option><option value="published">Published</option><option value="draft">Draft</option><option value="featured">Featured</option>
          </select>
          <select value={f.sort} onChange={(e) => setFilter({ sort: e.target.value })}>
            {Object.entries(SORTS).filter(([k]) => schema.v2 || ['newest', 'oldest', 'title', 'downloads'].includes(k)).map(([k, v]) => <option key={k} value={k}>{v[2]}</option>)}
          </select>
        </div>
      </div>

      {msg && <p className="err">{msg}</p>}
      {backfill && <Banner>{backfill}</Banner>}

      <div className="card row wrap-btn bulkbar">
        <label className="row small"><input type="checkbox" className="chk" checked={allOnPage} onChange={() => setSel(allOnPage ? new Set() : new Set(rows.map((w) => w.id)))} /> Select page</label>
        <span className="muted small">{sel.size} selected</span>
        <button className="btn small gold" disabled={!sel.size} onClick={() => patch(selIds, { published: true }, 'bulk_publish')}>Publish</button>
        <button className="btn small" disabled={!sel.size} onClick={() => patch(selIds, { published: false }, 'bulk_unpublish')}>Unpublish</button>
        <select disabled={!sel.size} value="" onChange={(e) => bulkCategory(e.target.value)}>
          <option value="">Set category…</option><option value="__none">(none)</option>
          {cats.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
        </select>
        <button className="btn small danger" disabled={!sel.size} onClick={bulkDelete}>Delete…</button>
        {schema.v2 && <button className="btn small" onClick={runBackfill}>Measure missing metadata</button>}
      </div>

      {loading ? <Spinner /> : rows.length === 0 ? (
        <Empty>{total === 0 && !f.q && !f.type && !f.category && !f.status ? 'No wallpapers yet. Use Upload to add your first one.' : 'No wallpapers match these filters.'}</Empty>
      ) : rows.map((w) => (
        <div className="card item" key={w.id}>
          <div className="row">
            <input type="checkbox" className="chk" checked={sel.has(w.id)} onChange={() => toggle(w.id)} aria-label={'Select ' + w.name} />
            <button className="plain" onClick={() => setPreview(w)} aria-label={'Preview ' + w.name}><Thumb w={w} /></button>
            <div className="grow">
              <strong>{w.name}</strong>
              <div className="muted small">
                {w.type === 'live' ? 'Live' : 'Static'} · {w.category || 'No category'} · {mb(w.media_size_bytes || w.file_size_bytes)}
                {w.width ? ' · ' + w.width + '×' + w.height : ''}
              </div>
              <div className="small">
                <span className={w.published ? 'tag on' : 'tag'}>{w.published ? 'Published' : 'Draft'}</span>
                {w.featured && <span className="tag on">Featured</span>}
                {w.is_amoled && <span className="tag on">AMOLED</span>}
                {qualityLabel(w.width, w.height) && <span className="tag">{qualityLabel(w.width, w.height)}</span>}
              </div>
              {schema.v2 && <div className="muted small">👁 {w.views || 0} · ⬇ {w.downloads || 0} · ✔ {w.applies || 0}</div>}
            </div>
          </div>
          <div className="row wrap-btn">
            <button className="btn small gold" onClick={() => patch([w.id], { published: !w.published }, w.published ? 'unpublish' : 'publish')}>{w.published ? 'Unpublish' : 'Publish'}</button>
            <button className="btn small" onClick={() => patch([w.id], { featured: !w.featured }, w.featured ? 'unfeature' : 'feature')}>{w.featured ? 'Unfeature' : 'Feature'}</button>
            <button className="btn small" onClick={() => setEdit(w)}>Edit</button>
            <button className="btn small danger" onClick={() => del(w)}>Delete</button>
          </div>
        </div>
      ))}
      <Pager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />

      {edit && <EditModal w={edit} cats={cats} v2={schema.v2} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await load() }} />}
      {preview && <PreviewModal w={preview} onClose={() => setPreview(null)} />}
    </div>
  )
}

function EditModal({ w, cats, v2, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: w.name || '', category: w.category || '', description: w.description || '', tags: (w.tags || []).join(', '),
    creator: w.creator || '', source_url: w.source_url || '', license_info: w.license_info || '',
    is_amoled: !!w.is_amoled, published: !!w.published, featured: !!w.featured
  })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k, v) => setForm((o) => ({ ...o, [k]: v }))

  async function save() {
    if (!form.name.trim()) return setErr('Name is required')
    if (form.source_url && !/^https?:\/\//i.test(form.source_url.trim())) return setErr('Source link must start with http:// or https://')
    setBusy(true)
    const change = {
      name: form.name.trim(), category: form.category || null, description: form.description.trim() || null,
      tags: parseTags(form.tags), license_info: form.license_info.trim() || null,
      published: form.published, featured: form.featured
    }
    if (v2) Object.assign(change, { creator: form.creator.trim() || null, source_url: form.source_url.trim() || null, is_amoled: form.is_amoled })
    const { error } = await supabase.from('wallpapers').update(change).eq('id', w.id)
    setBusy(false)
    if (error) return setErr(error.message)
    await audit('edit_wallpaper', 'wallpaper', w.id, change)
    onSaved()
  }

  return (
    <Modal title="Edit wallpaper" onClose={onClose}>
      <div className="form">
        <input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Name" />
        <select value={form.category} onChange={(e) => set('category', e.target.value)}>
          <option value="">No category</option>
          {cats.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
        </select>
        <textarea value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Description" />
        <input value={form.tags} onChange={(e) => set('tags', e.target.value)} placeholder="Tags (comma separated)" />
        <input value={form.license_info} onChange={(e) => set('license_info', e.target.value)} placeholder="License / source info" />
        {v2 && <>
          <input value={form.creator} onChange={(e) => set('creator', e.target.value)} placeholder="Creator / attribution (optional)" />
          <input value={form.source_url} onChange={(e) => set('source_url', e.target.value)} placeholder="Source link (optional, https://…)" />
          <label className="row small"><input type="checkbox" className="chk" checked={form.is_amoled} onChange={(e) => set('is_amoled', e.target.checked)} /> True black / AMOLED-friendly (only tick if the image really is mostly pure black)</label>
        </>}
        <label className="row small"><input type="checkbox" className="chk" checked={form.published} onChange={(e) => set('published', e.target.checked)} /> Published</label>
        <label className="row small"><input type="checkbox" className="chk" checked={form.featured} onChange={(e) => set('featured', e.target.checked)} /> Featured</label>
        {err && <p className="err">{err}</p>}
        <div className="row"><button className="btn gold grow" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button><button className="btn grow" onClick={onClose}>Cancel</button></div>
      </div>
    </Modal>
  )
}

function PreviewModal({ w, onClose }) {
  return (
    <Modal title={w.name} onClose={onClose} wide>
      {w.type === 'live'
        ? <video src={w.media_url} poster={w.thumbnail_url} controls loop muted playsInline className="pv" />
        : <img src={w.media_url} alt={w.name} className="pv" />}
      <table className="meta">
        <tbody>
          <tr><td>Type</td><td>{w.type}</td></tr>
          <tr><td>Resolution</td><td>{w.width ? w.width + ' × ' + w.height : 'Not measured yet'}</td></tr>
          <tr><td>File size</td><td>{w.media_size_bytes ? mb(w.media_size_bytes) : 'Not recorded'}</td></tr>
          <tr><td>Format</td><td>{w.file_format || 'Not recorded'}</td></tr>
          {w.type === 'live' && <tr><td>Duration</td><td>{w.duration_seconds ? w.duration_seconds + ' s' : 'Not recorded'}</td></tr>}
          <tr><td>Dominant colour</td><td>{w.dominant_color ? <span><span className="swatch" style={{ background: w.dominant_color }} /> {w.dominant_color} ({w.color_group})</span> : 'Not measured yet'}</td></tr>
          <tr><td>License / source</td><td>{w.license_info || '—'}</td></tr>
          <tr><td>Uploaded</td><td>{fmtDate(w.created_at)}</td></tr>
        </tbody>
      </table>
    </Modal>
  )
}
