import { useEffect, useRef, useState } from 'react'
import { supabase } from '../supabase'
import { useSchema } from '../lib/schema'
import { MAX_IMG, MAX_VID, IMG_TYPES, mb, parseTags, errText } from '../lib/utils'
import { analyzeImage, makeImageThumb, videoInfo, videoPoster, sha256, extOf } from '../lib/media'
import { uploadWithProgress, pathFromUrl, removeFilesSafely, logOrphan } from '../lib/storage'
import { audit } from '../lib/audit'

const base = (n) => n.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim()

export default function Upload({ go }) {
  const schema = useSchema()
  const [cats, setCats] = useState([])
  const [type, setType] = useState('static')
  const [shared, setShared] = useState({ category: '', tags: '', license: '', description: '', publish: false, featured: false, allowDup: false })
  const [items, setItems] = useState([])
  const [running, setRunning] = useState(false)
  const aborts = useRef({})
  const [key, setKey] = useState(0)

  useEffect(() => { supabase.from('categories').select('id,name').order('sort_order').then(({ data }) => setCats(data || [])) }, [])

  const patchItem = (id, p) => setItems((all) => all.map((i) => (i.id === id ? { ...i, ...p } : i)))

  function addFiles(fileList) {
    const live = type === 'live'
    const next = []
    for (const file of fileList) {
      let problem = ''
      if (live) {
        if (file.type !== 'video/mp4') problem = 'Live wallpapers must be MP4 video'
        else if (file.size > MAX_VID) problem = 'Video must be under 50 MB'
      } else {
        if (!IMG_TYPES.includes(file.type)) problem = 'Use JPG, PNG or WEBP'
        else if (file.size > MAX_IMG) problem = 'Image must be under 10 MB'
      }
      next.push({ id: crypto.randomUUID(), file, name: base(file.name), status: problem ? 'invalid' : 'ready', progress: 0, error: problem, type: live ? 'live' : 'static' })
    }
    setItems((o) => [...o, ...next])
    setKey((k) => k + 1)
  }

  async function processOne(it) {
    const live = it.type === 'live'
    const ctl = new AbortController()
    aborts.current[it.id] = ctl
    const uploaded = []
    try {
      if (!shared.license.trim()) throw new Error('Enter license / source info first')
      if (!it.name.trim()) throw new Error('Name is required')
      patchItem(it.id, { status: 'analysing', progress: 0, error: '' })
      const hash = await sha256(it.file)
      if (schema.v2 && !shared.allowDup) {
        const dup = await supabase.from('wallpapers').select('name').eq('content_hash', hash).limit(1)
        if (!dup.error && dup.data?.length) throw new Error('Duplicate of existing wallpaper "' + dup.data[0].name + '" (tick “Allow duplicates” to upload anyway)')
      }
      let meta, thumbBlob
      if (live) {
        const info = await videoInfo(it.file)
        const poster = await videoPoster(it.file)
        thumbBlob = poster.blob
        meta = { width: info.width, height: info.height, duration_seconds: info.duration, file_format: 'mp4', ...poster.colors }
      } else {
        const a = await analyzeImage(it.file)
        thumbBlob = await makeImageThumb(it.file)
        meta = { ...a, duration_seconds: null, file_format: extOf(it.file) === 'jpeg' ? 'jpg' : extOf(it.file) }
      }
      ctl.signal.throwIfAborted?.()

      const id = crypto.randomUUID()
      const mediaPath = (live ? 'videos/' : 'images/') + id + '.' + extOf(it.file)
      const thumbPath = 'thumbs/' + id + '.jpg'
      patchItem(it.id, { status: 'uploading', progress: 0 })
      const mediaUrl = await uploadWithProgress(it.file, mediaPath, { contentType: it.file.type, signal: ctl.signal, onProgress: (p) => patchItem(it.id, { progress: p * 0.9 }) })
      uploaded.push(mediaPath)
      const thumbUrl = await uploadWithProgress(thumbBlob, thumbPath, { contentType: 'image/jpeg', signal: ctl.signal, onProgress: (p) => patchItem(it.id, { progress: 0.9 + p * 0.1 }) })
      uploaded.push(thumbPath)

      patchItem(it.id, { status: 'saving' })
      const row = {
        id, name: it.name.trim(), type: it.type,
        category: shared.category || null, description: shared.description.trim() || null,
        tags: parseTags(shared.tags), license_info: shared.license.trim(),
        media_url: mediaUrl, thumbnail_url: thumbUrl,
        file_size_bytes: it.file.size + thumbBlob.size,
        published: shared.publish, featured: shared.featured
      }
      if (schema.v2) Object.assign(row, meta, { media_size_bytes: it.file.size, content_hash: hash })
      else row.duration_seconds = meta.duration_seconds
      const { error } = await supabase.from('wallpapers').insert(row)
      if (error) throw error
      await audit('upload_wallpaper', 'wallpaper', id, { name: row.name, type: row.type })
      patchItem(it.id, { status: 'done', progress: 1 })
    } catch (e) {
      // roll back files so nothing is left behind without a database row
      let orphanNote = ''
      if (uploaded.length) {
        const r = await removeFilesSafely(uploaded, null)
        if (r.failed.length) orphanNote = ' — cleanup failed for ' + r.failed.join(', ') + ' (logged in App Settings → Orphaned files)'
      }
      const cancelled = /cancel/i.test(errText(e))
      patchItem(it.id, { status: cancelled ? 'cancelled' : 'failed', error: errText(e) + orphanNote })
    } finally {
      delete aborts.current[it.id]
    }
  }

  async function startAll() {
    if (running) return
    setRunning(true)
    // sequential: gentle on free-tier bandwidth and easy to reason about
    for (const it of items.filter((i) => ['ready', 'failed', 'cancelled'].includes(i.status))) {
      await processOne(it)
    }
    setRunning(false)
  }

  const cancel = (id) => aborts.current[id]?.abort()
  const retry = (it) => processOne(it)
  const remove = (id) => setItems((o) => o.filter((i) => i.id !== id))
  const pending = items.filter((i) => ['ready', 'failed', 'cancelled'].includes(i.status)).length
  const doneCount = items.filter((i) => i.status === 'done').length

  return (
    <div>
      <h2>Upload</h2>
      <div className="card form">
        <select value={type} onChange={(e) => { setType(e.target.value); setItems([]) }}>
          <option value="static">Static (images)</option>
          <option value="live">Live (MP4 video)</option>
        </select>
        <select value={shared.category} onChange={(e) => setShared({ ...shared, category: e.target.value })}>
          <option value="">Category (optional)</option>
          {cats.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
        </select>
        <textarea value={shared.description} onChange={(e) => setShared({ ...shared, description: e.target.value })} placeholder="Description for all files in this batch (optional)" />
        <input value={shared.tags} onChange={(e) => setShared({ ...shared, tags: e.target.value })} placeholder="Tags for this batch (comma separated)" />
        <input value={shared.license} onChange={(e) => setShared({ ...shared, license: e.target.value })} placeholder="License / source (required, e.g. Original work)" />
        <label className="row small"><input type="checkbox" className="chk" checked={shared.publish} onChange={(e) => setShared({ ...shared, publish: e.target.checked })} /> Publish immediately (otherwise saved as draft)</label>
        <label className="row small"><input type="checkbox" className="chk" checked={shared.featured} onChange={(e) => setShared({ ...shared, featured: e.target.checked })} /> Mark as featured</label>
        {schema.v2 && <label className="row small"><input type="checkbox" className="chk" checked={shared.allowDup} onChange={(e) => setShared({ ...shared, allowDup: e.target.checked })} /> Allow duplicates (skip duplicate check)</label>}
        <label className="muted small">{type === 'live' ? 'Videos (MP4, max 50 MB each). A thumbnail is taken from the video automatically.' : 'Images (JPG/PNG/WEBP, max 10 MB each). Grid thumbnails are generated automatically.'}</label>
        <input key={key} type="file" multiple accept={type === 'live' ? 'video/mp4' : 'image/jpeg,image/png,image/webp'} onChange={(e) => addFiles([...e.target.files])} />
      </div>

      {items.length > 0 && (
        <div className="card row between">
          <span className="muted small">{items.length} file(s) · {doneCount} uploaded · {pending} waiting</span>
          <button className="btn gold" disabled={running || pending === 0} onClick={startAll}>{running ? 'Uploading…' : 'Start upload'}</button>
        </div>
      )}

      {items.map((it) => (
        <div className="card" key={it.id}>
          <div className="row between">
            <input className="grow" value={it.name} disabled={['uploading', 'analysing', 'saving', 'done'].includes(it.status)} onChange={(e) => patchItem(it.id, { name: e.target.value })} aria-label="Wallpaper name" />
            <span className="muted small">{mb(it.file.size)}</span>
          </div>
          <div className="bar"><div style={{ width: Math.round(it.progress * 100) + '%' }} /></div>
          <div className="row between wrap-btn">
            <span className={'small ' + (it.status === 'failed' || it.status === 'invalid' ? 'err' : 'muted')}>
              {{ ready: 'Ready', invalid: 'Invalid', analysing: 'Checking file…', uploading: 'Uploading…', saving: 'Saving…', done: '✔ Uploaded', failed: 'Failed', cancelled: 'Cancelled' }[it.status]}
              {it.error ? ' — ' + it.error : ''}
            </span>
            <span className="row">
              {['uploading', 'analysing'].includes(it.status) && <button className="btn small" onClick={() => cancel(it.id)}>Cancel</button>}
              {['failed', 'cancelled'].includes(it.status) && !running && <button className="btn small gold" onClick={() => retry(it)}>Retry</button>}
              {!['uploading', 'analysing', 'saving'].includes(it.status) && <button className="btn small" onClick={() => remove(it.id)}>Remove</button>}
            </span>
          </div>
        </div>
      ))}
      {doneCount > 0 && pending === 0 && !running && (
        <div className="card row between"><span>All done.</span><button className="btn gold small" onClick={() => go('wallpapers')}>View wallpapers</button></div>
      )}
    </div>
  )
}
