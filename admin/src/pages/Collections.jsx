import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { useSchema } from '../lib/schema'
import { slugify, SLUG_RE, safeSearch, errText } from '../lib/utils'
import { uploadWithProgress, pathFromUrl, removeFilesSafely } from '../lib/storage'
import { audit } from '../lib/audit'
import { Banner, Empty, Modal, MoveButtons, Spinner, Thumb } from '../ui/kit'

export default function Collections() {
  const schema = useSchema()
  const [list, setList] = useState(null)
  const [msg, setMsg] = useState('')
  const [edit, setEdit] = useState(null)   // collection object or {} for new
  const [manage, setManage] = useState(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('collections').select('*, collection_items(count)').order('sort_order')
    if (error) return setMsg(error.message)
    setList(data)
  }, [])
  useEffect(() => { if (schema.v3) load() }, [schema.v3, load])

  if (!schema.v3) return <Banner kind="warn">Collections need <code>003_discovery.sql</code> to be applied first.</Banner>
  if (!list) return msg ? <p className="err">{msg}</p> : <Spinner />

  async function toggle(c, field) {
    const { error } = await supabase.from('collections').update({ [field]: !c[field] }).eq('id', c.id)
    if (error) return setMsg(error.message)
    await audit('collection_' + field, 'collection', c.id, { value: !c[field] })
    load()
  }
  async function del(c) {
    if (!window.confirm('Delete collection "' + c.title + '"?\nIts wallpapers are NOT deleted — only the grouping is removed.')) return
    const { error } = await supabase.from('collections').delete().eq('id', c.id)
    if (error) return setMsg(error.message)
    if (c.cover_url) await removeFilesSafely([pathFromUrl(c.cover_url)], null)
    await audit('delete_collection', 'collection', c.id, { title: c.title })
    load()
  }
  async function move(i, j) {
    const ordered = list.map((c, idx) => ({ id: c.id, sort_order: idx + 1 }))
    const t = ordered[i].sort_order; ordered[i].sort_order = ordered[j].sort_order; ordered[j].sort_order = t
    for (const o of [ordered[i], ordered[j]]) await supabase.from('collections').update({ sort_order: o.sort_order }).eq('id', o.id)
    load()
  }

  return (
    <div>
      <div className="row between"><h2>Collections</h2><button className="btn gold" onClick={() => setEdit({})}>New collection</button></div>
      <p className="muted small">Example ideas: Midnight, Luxury Lifestyle, Minimal Living, Dark Academia, Futuristic World, Nature Escapes, Supercar. A collection only appears in the app when it is published and contains at least one published wallpaper.</p>
      {msg && <p className="err">{msg}</p>}
      {list.length === 0 && <Empty>No collections yet.</Empty>}
      {list.map((c, i) => {
        const n = c.collection_items?.[0]?.count || 0
        return (
          <div className="card" key={c.id}>
            <div className="row between">
              <div className="row">
                {c.cover_url && <img src={c.cover_url} alt="" className="thumb sm" />}
                <div>
                  <strong>{c.title}</strong>
                  <div className="muted small">{n} wallpaper(s) · /{c.slug}</div>
                  <div className="small">
                    <span className={c.published ? 'tag on' : 'tag'}>{c.published ? 'Published' : 'Draft'}</span>
                    {c.featured && <span className="tag on">Featured</span>}
                  </div>
                </div>
              </div>
              <MoveButtons index={i} count={list.length} onMove={move} />
            </div>
            <div className="row wrap-btn">
              <button className="btn small gold" onClick={() => setManage(c)}>Wallpapers…</button>
              <button className="btn small" onClick={() => setEdit(c)}>Edit</button>
              <button className="btn small" onClick={() => toggle(c, 'published')}>{c.published ? 'Unpublish' : 'Publish'}</button>
              <button className="btn small" onClick={() => toggle(c, 'featured')}>{c.featured ? 'Unfeature' : 'Feature'}</button>
              <button className="btn small danger" onClick={() => del(c)}>Delete</button>
            </div>
          </div>
        )
      })}
      {edit && <CollectionForm c={edit} count={list.length} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />}
      {manage && <ItemsModal c={manage} onClose={() => { setManage(null); load() }} />}
    </div>
  )
}

function CollectionForm({ c, count, onClose, onSaved }) {
  const isNew = !c.id
  const [f, setF] = useState({ title: c.title || '', slug: c.slug || '', description: c.description || '', published: !!c.published, featured: !!c.featured })
  const [cover, setCover] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    const title = f.title.trim()
    const slug = (f.slug || slugify(title)).trim()
    if (!title) return setErr('Title is required')
    if (!SLUG_RE.test(slug)) return setErr('Slug may only contain lowercase letters, numbers and single dashes')
    if (cover && (!['image/jpeg', 'image/png', 'image/webp'].includes(cover.type) || cover.size > 5 * 1024 * 1024)) return setErr('Cover must be JPG/PNG/WEBP under 5 MB')
    setBusy(true)
    let coverUrl = c.cover_url || null, coverPath = null
    try {
      if (cover) {
        coverPath = 'covers/col-' + Date.now() + '.' + cover.type.split('/')[1].replace('jpeg', 'jpg')
        coverUrl = await uploadWithProgress(cover, coverPath, { contentType: cover.type })
      }
      const row = { title, slug, description: f.description.trim() || null, published: f.published, featured: f.featured, cover_url: coverUrl }
      let res
      if (isNew) res = await supabase.from('collections').insert({ ...row, sort_order: count + 1 }).select('id').single()
      else res = await supabase.from('collections').update(row).eq('id', c.id)
      if (res.error) {
        if (coverPath) await removeFilesSafely([coverPath], null)
        throw new Error(/duplicate|unique/i.test(res.error.message) ? 'That slug is already used by another collection' : res.error.message)
      }
      if (cover && c.cover_url) await removeFilesSafely([pathFromUrl(c.cover_url)], null)
      await audit(isNew ? 'create_collection' : 'edit_collection', 'collection', isNew ? res.data.id : c.id, { title })
      onSaved()
    } catch (e) { setErr(errText(e)) }
    setBusy(false)
  }

  return (
    <Modal title={isNew ? 'New collection' : 'Edit collection'} onClose={onClose}>
      <div className="form">
        <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value, slug: isNew ? slugify(e.target.value) : f.slug })} placeholder="Title" />
        <input value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} placeholder="slug" />
        <textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Description" />
        <label className="muted small">Cover image (optional){c.cover_url ? ' — choosing a file replaces the current cover' : ''}</label>
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setCover(e.target.files[0] || null)} />
        <label className="row small"><input type="checkbox" className="chk" checked={f.published} onChange={(e) => setF({ ...f, published: e.target.checked })} /> Published</label>
        <label className="row small"><input type="checkbox" className="chk" checked={f.featured} onChange={(e) => setF({ ...f, featured: e.target.checked })} /> Featured collection</label>
        {err && <p className="err">{err}</p>}
        <div className="row"><button className="btn gold grow" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button><button className="btn grow" onClick={onClose}>Cancel</button></div>
      </div>
    </Modal>
  )
}

function ItemsModal({ c, onClose }) {
  const [items, setItems] = useState(null)
  const [q, setQ] = useState('')
  const [results, setResults] = useState([])
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('collection_items').select('wallpaper_id, position, wallpapers(id,name,thumbnail_url,media_url,published)').eq('collection_id', c.id).order('position')
    if (error) return setMsg(error.message)
    setItems(data)
  }, [c.id])
  useEffect(() => { load() }, [load])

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

  async function add(w) {
    if (items.some((i) => i.wallpaper_id === w.id)) return setMsg('Already in this collection')
    const { error } = await supabase.from('collection_items').insert({ collection_id: c.id, wallpaper_id: w.id, position: items.length })
    if (error) return setMsg(error.message)
    await audit('collection_add', 'collection', c.id, { wallpaper: w.id })
    setMsg(''); load()
  }
  async function remove(i) {
    const { error } = await supabase.from('collection_items').delete().eq('collection_id', c.id).eq('wallpaper_id', i.wallpaper_id)
    if (error) return setMsg(error.message)
    await audit('collection_remove', 'collection', c.id, { wallpaper: i.wallpaper_id })
    load()
  }
  async function move(a, b) {
    const arr = items.slice()
    ;[arr[a], arr[b]] = [arr[b], arr[a]]
    for (let k = 0; k < arr.length; k++) {
      if (arr[k].position !== k) await supabase.from('collection_items').update({ position: k }).eq('collection_id', c.id).eq('wallpaper_id', arr[k].wallpaper_id)
    }
    load()
  }

  return (
    <Modal title={c.title + ' — wallpapers'} onClose={onClose} wide>
      {msg && <p className="err">{msg}</p>}
      <h3>In this collection</h3>
      {!items ? <Spinner /> : items.length === 0 ? <p className="muted small">Empty. Add wallpapers below.</p> : items.map((i, idx) => (
        <div className="row between item-row" key={i.wallpaper_id}>
          <div className="row"><Thumb w={i.wallpapers} size="sm" /><span>{i.wallpapers?.name}{i.wallpapers && !i.wallpapers.published && <span className="tag">Unpublished</span>}</span></div>
          <div className="row"><MoveButtons index={idx} count={items.length} onMove={move} /><button className="btn small danger" onClick={() => remove(i)}>Remove</button></div>
        </div>
      ))}
      <h3>Add published wallpapers</h3>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name…" />
      <div className="picker">
        {results.map((w) => (
          <button key={w.id} className="plain pick" onClick={() => add(w)} title={w.name}><Thumb w={w} size="sm" /><span className="small">{w.name}</span></button>
        ))}
        {results.length === 0 && <p className="muted small">No published wallpapers found.</p>}
      </div>
    </Modal>
  )
}
