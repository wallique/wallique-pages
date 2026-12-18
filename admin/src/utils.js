import { BUCKET } from './supabase'

export const MAX_IMG = 10 * 1024 * 1024
export const MAX_VID = 50 * 1024 * 1024
export const IMG_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const FREE_LIMIT = 1024 * 1024 * 1024

export function mb(bytes) {
  return ((bytes || 0) / 1024 / 1024).toFixed(1) + ' MB'
}

export function pathFromUrl(url) {
  if (!url) return null
  const marker = '/object/public/' + BUCKET + '/'
  const i = url.indexOf(marker)
  return i === -1 ? null : decodeURIComponent(url.slice(i + marker.length))
}

export function videoDuration(file) {
  return new Promise((resolve) => {
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.onloadedmetadata = () => {
      const d = Math.round(v.duration * 10) / 10
      URL.revokeObjectURL(v.src)
      resolve(isFinite(d) ? d : null)
    }
    v.onerror = () => resolve(null)
    v.src = URL.createObjectURL(file)
  })
}
