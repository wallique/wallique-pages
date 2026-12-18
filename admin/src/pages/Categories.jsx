import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { useSchema, fetchAll } from '../lib/schema'
import { slugify, SLUG_RE, errText } from '../lib/utils'
import { uploadWithProgress, pathFromUrl, removeFilesSafely } from '../lib/storage'
import { audit } from '../lib/audit'
import { Empty, MoveButtons, Spinner } from '../ui/kit'

export default function Categories() {
  const schema = useSchema()
  const [cats, setCats] = useState(null)
  const [counts, setCounts] = useState({})
  const [msg, setMsg] = useState('')
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [editId, setEditId] = useState(null)
  const [form, setForm] = useState({})

  const load = useCallback(async () => {
    const c = await supabase.from('categories').select('*').order('sort_order')
    if (c.error) return setMsg(c.error.message)
    setCats(c.data)
    try {
      const w = await fetchAll('wallpapers', 'category')
      const m = {}
      w.forEach((x) => { if (x.category) m[x.category] = (m[x.category] || 0) + 1 })
      setCounts(m)
    } catch { /* counts optional */ }
  }, [])
  useEffect(() => { load() }, [load])

  async function add(e) {
    e.preventDefault()
    const n = name.trim()
    if (!n) return
    const s = slug.trim() || slugify(n)
    if (schema.v2 && !SLUG_RE.test(s)) return setMsg('Slug may only contain lowercase letters, numbers and single dashes')
    if (cats.some((c) => c.name.toLowerCase() === n.toLowerCase())) return setMsg('A category with this name already exists')
    const row = { name: n, sort_order: (cats.reduce((m, c) => Math.max(m, c.sort_order || 0), 0)) + 1 }
    if (schema.v2) row.slug = s
    const { error } = await supabase.from('categories').insert(row)
    if (error) return setMsg(/duplicate|unique/i.test(error.message) ? 'That name or slug is already used' : error.message)
    await audit('create_category', 'category', n)
    setName(''); setSlug(''); setMsg('')
    load()
  }

  async function saveEdit(c) {
    const n = form.name.trim()
    if (!n) return setMsg('Name is required')
    const change = { name: n }
    if (schema.v2) {
      if (!SLUG_RE.test(form.slug)) return setMsg('Slug may only contain lowercase letters, numbers and single dashes')
      change.slug = form.slug
    }
    const { error } = await supabase.from('categories').update(change).eq('id', c.id)
    if (error) return setMsg(/duplicate|unique/i.test(error.message) ? 'That name or slug is already used' : error.message)
    await audit('edit_category', 'category', c.id, change)
    setEditId(null); setMsg('')
    load()
  }

  async function move(i, j) {
    const a = cats[i], b = cats[j]
    // swap sort_order values (re-number first if they are equal)
    const ordered = cats.map((c, idx) => ({ id: c.id, sort_order: idx + 1 }))
    const t = ordered[i].sort_order; ordered[i].sort_order = ordered[j].sort_order; ordered[j].sort_order = t
    for (const o of [ordered[i], ordered[j]]) {
      const { error } = await supabase.from('categories').update({ sort_order: o.sort_order }).eq('id', o.id)
      if (error) return setMsg(error.message)
    }
    await audit('reorder_categories', 'category', a.id + ',' + b.id)
    load()
  }

  async function toggleVisible(c) {
    const { error } = await supabase.from('categories').update({ visible: c.visible === false }).eq('id', c.id)
    if (error) return setMsg(error.message)
    await audit(c.visible === false ? 'show_category' : 'hide_category', 'category', c.id)
    load()
  }

  async function del(c) {
    const n = counts[c.name] || 0
    if (n > 0) return setMsg('"' + c.name + '" is used by ' + n + ' wallpaper(s). Move them to another category first (Wallpapers → select → Set category…).')
    if (!window.confirm('Delete category "' + c.name + '"?')) return
    const { error } = await supabase.from('categories').delete().eq('id', c.id)
    if (error) return setMsg(error.message)
    if (c.cover_url) await removeFilesSafely([pathFromUrl(c.cover_url)], null)
    await audit('delete_category', 'category', c.id, { name: c.name })
    setMsg('')
    load()
  }

  async function setCover(c, file) {
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) return setMsg('Cover must be JPG/PNG/WEBP under 5 MB')
    try {
      const path = 'covers/cat-' + c.id + '-' + Date.now() + '.' + file.type.split('/')[1].replace('jpeg', 'jpg')
      const url = await uploadWithProgress(file, path, { contentType: file.type })
      const { error } = await supabase.from('categories').update({ cover_url: url }).eq('id', c.id)
      if (error) { await removeFilesSafely([path], null); throw error }
      if (c.cover_url) await removeFilesSafely([pathFromUrl(c.cover_url)], null)
      await audit('set_category_cover', 'category', c.id)
      setMsg('')
      load()
    } catch (e) { setMsg(errText(e)) }
  }

  if (!cats) return msg ? <p className="err">{msg}</p> : <Spinner />

  return (
    <div>
      <h2>Categories</h2>
      <p className="muted small">Suggested starting set: Nature, Cars, Anime, Architecture, Abstract, Minimal, Dark, Space, Gaming, AMOLED, Luxury, Photography, Animals, Art, Landscapes, Technology. Add only the ones you will actually fill.</p>
      <form className="card form" onSubmit={add}>
        <input value={name} onChange={(e) => { setName(e.target.value); setSlug(slugify(e.target.value)) }} placeholder="New category name" />
        {schema.v2 && <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="slug (auto)" />}
        <button className="btn gold">Add category</button>
      </form>
      {msg && <p className="err">{msg}</p>}
      {cats.length === 0 && <Empty>No categories yet.</Empty>}
      {cats.map((c, i) => (
        <div className="card" key={c.id}>
          {editId === c.id ? (
            <div className="form">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              {schema.v2 && <input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />}
              <p className="muted small">Renaming also renames the category on its {counts[c.name] || 0} wallpaper(s).</p>
              <div className="row"><button className="btn gold grow" onClick={() => saveEdit(c)}>Save</button><button className="btn grow" onClick={() => setEditId(null)}>Cancel</button></div>
            </div>
          ) : (
            <>
              <div className="row between">
                <div className="row">
                  {c.cover_url && <img src={c.cover_url} alt="" className="thumb sm" />}
                  <div>
                    <strong>{c.name}</strong> {c.visible === false && <span className="tag">Hidden in app</span>}
                    <div className="muted small">{counts[c.name] || 0} wallpaper(s){c.slug ? ' · /' + c.slug : ''}</div>
                  </div>
                </div>
                <MoveButtons index={i} count={cats.length} onMove={move} />
              </div>
              <div className="row wrap-btn">
                <button className="btn small" onClick={() => { setEditId(c.id); setForm({ name: c.name, slug: c.slug || slugify(c.name) }) }}>Edit</button>
                {schema.v2 && <button className="btn small" onClick={() => toggleVisible(c)}>{c.visible === false ? 'Show' : 'Hide'}</button>}
                {schema.v2 && <label className="btn small filebtn">Cover…<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => setCover(c, e.target.files[0])} /></label>}
                <button className="btn small danger" onClick={() => del(c)}>Delete</button>
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  )
}
