import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabase'
import { useSchema } from '../lib/schema'
import { audit } from '../lib/audit'
import { errText, fmtDate, slugify, SLUG_RE } from '../lib/utils'
import { renderMarkdown, pageHref, DEFAULT_SLUGS } from '../lib/markdown'
import { Banner, Empty, MoveButtons, Spinner } from '../ui/kit'
import defaultPages from '../../../legal/pages.json'

// Where the public website lives, relative to this admin (…/admin/ and …/ are siblings on GitHub Pages).
const SITE = '../'

const blank = () => ({ slug: '', title: '', body: '', sort_order: 1000, show_in_menu: true, published: true, is_default: false, _new: true })

export default function LegalPages({ go, sub, onLegalChanged }) {
  const schema = useSchema()
  const [rows, setRows] = useState(null)
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('legal_pages').select('*').order('sort_order', { ascending: true })
    if (error) return setMsg(errText(error))
    setRows(data || [])
  }, [])

  useEffect(() => { if (schema.v4) load() }, [schema.v4, load])

  if (!schema.v4) {
    return (
      <div>
        <h2>Legal pages</h2>
        <Banner kind="warn">Run <code>supabase/migrations/004_legal_pages.sql</code> in the Supabase SQL Editor first. It creates the table and adds the default pages.</Banner>
      </div>
    )
  }
  if (!rows) return <div><h2>Legal pages</h2>{msg ? <p className="err">{msg}</p> : <Spinner />}</div>

  const selected = sub === 'new' ? blank() : rows.find((r) => r.slug === sub)

  async function move(a, b) {
    const x = rows.slice();
    [x[a], x[b]] = [x[b], x[a]]
    // renumber 10, 20, 30 … so the order is stable
    const updated = x.map((r, i) => ({ ...r, sort_order: (i + 1) * 10 }))
    setRows(updated)
    const changed = updated.filter((r, i) => r.sort_order !== rows.find((o) => o.slug === r.slug)?.sort_order)
    const results = await Promise.all(changed.map((r) => supabase.from('legal_pages').update({ sort_order: r.sort_order }).eq('slug', r.slug)))
    const failed = results.find((r) => r.error)
    if (failed) setMsg(errText(failed.error))
    else { setMsg(''); await audit('reorder_legal_pages', 'legal_pages', null); onLegalChanged?.() }
  }

  const refresh = async () => { await load(); onLegalChanged?.() }

  return (
    <div>
      <h2>Legal pages</h2>
      <p className="muted small">
        Privacy policy, terms and similar pages. They appear on your website and in the app’s Profile → Legal list and in the three-line menu of this panel.
        Changes go live immediately, no rebuild needed.
      </p>
      {msg && <p className="err">{msg}</p>}

      {selected ? (
        <Editor key={selected.slug || 'new'} row={selected} count={rows.length} onClose={() => go('legal')} onSaved={async (slug) => { await refresh(); go('legal/' + slug) }} onDeleted={async () => { await refresh(); go('legal') }} />
      ) : (
        <>
          <button className="btn gold" onClick={() => go('legal/new')}>+ Add new page</button>
          <div style={{ height: 12 }} />
          {rows.length === 0 && <Empty>No pages yet.</Empty>}
          {rows.map((r, i) => (
            <div className="card row between" key={r.slug}>
              <button className="plain grow" onClick={() => go('legal/' + r.slug)}>
                <div><b>{r.title}</b></div>
                <div className="muted small">/{r.slug} · updated {fmtDate(r.updated_at)}</div>
                <div>
                  <span className={'tag ' + (r.published ? 'on' : '')}>{r.published ? 'Published' : 'Draft'}</span>
                  <span className={'tag ' + (r.show_in_menu ? 'on' : '')}>{r.show_in_menu ? 'In menu' : 'Not in menu'}</span>
                </div>
              </button>
              <MoveButtons index={i} count={rows.length} onMove={move} />
            </div>
          ))}
        </>
      )}
    </div>
  )
}

function Editor({ row, count, onClose, onSaved, onDeleted }) {
  const isNew = !!row._new
  const [f, setF] = useState({ title: row.title, slug: row.slug, body: row.body, published: row.published, show_in_menu: row.show_in_menu })
  const [slugTouched, setSlugTouched] = useState(false)
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const html = useMemo(() => renderMarkdown(f.body), [f.body])
  const original = defaultPages.find((p) => p.slug === row.slug)

  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const onTitle = (v) => setF((x) => ({ ...x, title: v, slug: isNew && !slugTouched ? slugify(v) : x.slug }))

  async function save() {
    setErr('')
    const slug = f.slug.trim()
    if (!f.title.trim()) return setErr('Title is required.')
    if (!SLUG_RE.test(slug)) return setErr('Address (slug) may only contain small letters, numbers and single dashes, e.g. refund-policy.')
    setBusy(true)
    const payload = { title: f.title.trim(), body: f.body, published: f.published, show_in_menu: f.show_in_menu, updated_at: new Date().toISOString() }
    let res
    if (isNew) res = await supabase.from('legal_pages').insert({ slug, sort_order: (count + 1) * 10, is_default: false, ...payload })
    else res = await supabase.from('legal_pages').update(payload).eq('slug', slug)
    setBusy(false)
    if (res.error) return setErr(res.error.code === '23505' ? 'A page with this address already exists.' : errText(res.error))
    await audit(isNew ? 'create_legal_page' : 'update_legal_page', 'legal_pages', slug)
    onSaved(slug)
  }

  async function remove() {
    if (!window.confirm('Delete the page "' + row.title + '" for good? The link will stop working.')) return
    setBusy(true)
    const { error } = await supabase.from('legal_pages').delete().eq('slug', row.slug)
    setBusy(false)
    if (error) return setErr(errText(error))
    await audit('delete_legal_page', 'legal_pages', row.slug)
    onDeleted()
  }

  function restore() {
    if (!original) return
    if (!window.confirm('Replace the current text with the original default text? (Not saved until you press Save.)')) return
    setF((x) => ({ ...x, title: original.title, body: original.body }))
  }

  return (
    <div className="form">
      <button className="link" style={{ alignSelf: 'flex-start' }} onClick={onClose}>← All pages</button>
      <h3 style={{ margin: '4px 0' }}>{isNew ? 'New page' : 'Edit: ' + row.title}</h3>

      <label className="small muted">Title</label>
      <input value={f.title} onChange={(e) => onTitle(e.target.value)} placeholder="e.g. Refund Policy" maxLength={120} />

      <label className="small muted">Address (slug){isNew ? '' : ' (cannot be changed)'}</label>
      <input value={f.slug} disabled={!isNew} onChange={(e) => { setSlugTouched(true); set('slug', slugify(e.target.value)) }} placeholder="refund-policy" maxLength={60} />
      {f.slug && <div className="small muted">Website address: <code>{SITE.replace('../', '…/')}{pageHref(f.slug)}</code>{!DEFAULT_SLUGS.includes(f.slug) && ' (new pages open through page.html)'}</div>}

      <div className="row between wrap-btn">
        <label className="small muted">Text</label>
        <span className="row">
          <button className={'btn small ' + (!preview ? 'gold' : '')} onClick={() => setPreview(false)}>Write</button>
          <button className={'btn small ' + (preview ? 'gold' : '')} onClick={() => setPreview(true)}>Preview</button>
        </span>
      </div>
      {preview ? (
        <div className="card legal-preview" dangerouslySetInnerHTML={{ __html: html || '<p class="muted">Nothing to preview yet.</p>' }} />
      ) : (
        <textarea className="legal-text" value={f.body} onChange={(e) => set('body', e.target.value)} placeholder={'## Heading\n\nA paragraph. **Bold**, [a link](https://example.com).\n\n- a list item'} />
      )}
      <div className="small muted">Formatting: <code>## Heading</code> · <code>- list item</code> · <code>**bold**</code> · <code>[text](https://…)</code> · <code>[text](other-page-slug)</code> links to another page. Email addresses become links automatically.</div>

      <label className="row"><input type="checkbox" className="chk" checked={f.published} onChange={(e) => set('published', e.target.checked)} /> <span>Published (visible on the website and in the app)</span></label>
      <label className="row"><input type="checkbox" className="chk" checked={f.show_in_menu} onChange={(e) => set('show_in_menu', e.target.checked)} /> <span>Show in menus (website three-line menu, app Profile → Legal)</span></label>

      {err && <p className="err">{err}</p>}
      <div className="row wrap-btn">
        <button className="btn gold" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save page'}</button>
        {!isNew && <a className="btn" href={SITE + pageHref(row.slug)} target="_blank" rel="noopener noreferrer">View live page ↗</a>}
        {!isNew && original && <button className="btn" disabled={busy} onClick={restore}>Restore default text</button>}
        {!isNew && <button className="btn danger" disabled={busy} onClick={remove}>Delete</button>}
      </div>
    </div>
  )
}
