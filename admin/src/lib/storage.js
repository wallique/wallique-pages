import { supabase, SUPABASE_URL, SUPABASE_KEY, BUCKET } from '../supabase'

export function publicUrl(path) {
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
}

export function pathFromUrl(url) {
  if (!url) return null
  const marker = '/object/public/' + BUCKET + '/'
  const i = url.indexOf(marker)
  return i === -1 ? null : decodeURIComponent(url.slice(i + marker.length).split('?')[0])
}

// Upload with real progress + cancel (supabase-js has neither). Uses the signed-in admin's token.
export async function uploadWithProgress(blob, path, { contentType, onProgress, signal } = {}) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('You are signed out. Please log in again.')
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const form = new FormData()
    form.append('cacheControl', '31536000')
    form.append('', contentType && !(blob instanceof File) ? new File([blob], 'f', { type: contentType }) : blob)
    xhr.open('POST', SUPABASE_URL + '/storage/v1/object/' + BUCKET + '/' + path.split('/').map(encodeURIComponent).join('/'))
    xhr.setRequestHeader('Authorization', 'Bearer ' + token)
    xhr.setRequestHeader('apikey', SUPABASE_KEY)
    xhr.setRequestHeader('x-upsert', 'false')
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress && onProgress(e.loaded / e.total)
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve(publicUrl(path))
      let m = 'Upload failed (' + xhr.status + ')'
      try { m = JSON.parse(xhr.responseText).message || m } catch { /* ignore */ }
      reject(new Error(m))
    }
    xhr.onerror = () => reject(new Error('Network error during upload'))
    xhr.onabort = () => reject(new Error('Upload cancelled'))
    if (signal) {
      if (signal.aborted) return reject(new Error('Upload cancelled'))
      signal.addEventListener('abort', () => xhr.abort(), { once: true })
    }
    xhr.send(form)
  })
}

// Is this storage path still used by any other record?
export async function isReferenced(path, exceptWallpaperId) {
  const like = '%' + path + '%'
  let q = supabase.from('wallpapers').select('id', { count: 'exact', head: true }).or('media_url.ilike.' + like + ',thumbnail_url.ilike.' + like)
  if (exceptWallpaperId) q = q.neq('id', exceptWallpaperId)
  const w = await q
  if (w.error) return true // when unsure, never delete
  if ((w.count || 0) > 0) return true
  for (const table of ['categories', 'collections']) {
    const r = await supabase.from(table).select('id', { count: 'exact', head: true }).ilike('cover_url', like)
    if (!r.error && (r.count || 0) > 0) return true
  }
  return false
}

export async function logOrphan(path, reason) {
  await supabase.from('orphaned_files').insert({ bucket: BUCKET, path, reason })
}

// Remove files that are NOT referenced elsewhere. Failures are recorded as orphans.
// Returns { removed: [], kept: [], failed: [] }
export async function removeFilesSafely(paths, exceptWallpaperId) {
  const result = { removed: [], kept: [], failed: [] }
  const unique = [...new Set(paths.filter(Boolean))]
  for (const p of unique) {
    if (await isReferenced(p, exceptWallpaperId)) { result.kept.push(p); continue }
    const r = await supabase.storage.from(BUCKET).remove([p])
    if (r.error) {
      result.failed.push(p)
      await logOrphan(p, r.error.message)
    } else result.removed.push(p)
  }
  return result
}
