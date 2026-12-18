// Everything here measures REAL files in the browser. Nothing is guessed.

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => resolve({ img, url })
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('This file is not a readable image'))
    }
    img.src = url
  })
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const l = (max + min) / 2
  let h = 0, s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
  }
  return { h, s, l }
}

export function colorGroup(r, g, b) {
  const { h, s, l } = rgbToHsl(r, g, b)
  if (l < 0.12) return 'black'
  if (s < 0.14) return l > 0.82 ? 'white' : 'gray'
  if (l > 0.93) return 'white'
  if (h < 15 || h >= 345) return 'red'
  if (h < 40) return l < 0.35 ? 'brown' : 'orange'
  if (h < 65) return 'yellow'
  if (h < 160) return 'green'
  if (h < 200) return 'teal'
  if (h < 255) return 'blue'
  if (h < 295) return 'purple'
  return 'pink'
}

const hex = (n) => n.toString(16).padStart(2, '0')

// Analyse pixels on a 64px thumbnail: dominant colour (most populated colour bucket),
// colour group, and whether the image is genuinely "true black" (AMOLED friendly).
export function analyzePixels(source, sw, sh) {
  const scale = 64 / Math.max(sw, sh)
  const w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale))
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(source, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h).data
  const bins = new Map()
  let near = 0, total = 0, lum = 0
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2]
    total++
    if (Math.max(r, g, b) <= 14) near++
    lum += 0.2126 * r + 0.7152 * g + 0.0722 * b
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    const e = bins.get(key)
    if (e) { e.n++; e.r += r; e.g += g; e.b += b } else bins.set(key, { n: 1, r, g, b })
  }
  let best = null
  for (const e of bins.values()) if (!best || e.n > best.n) best = e
  const r = Math.round(best.r / best.n), g = Math.round(best.g / best.n), b = Math.round(best.b / best.n)
  const nearBlackShare = near / total
  const meanLum = lum / total / 255
  return {
    dominant_color: '#' + hex(r) + hex(g) + hex(b),
    color_group: colorGroup(r, g, b),
    // strict: at least 60 % of pixels are (near) pure black and the whole image is dark
    is_amoled: nearBlackShare >= 0.6 && meanLum < 0.1
  }
}

export async function analyzeImage(file) {
  const { img, url } = await loadImage(file)
  try {
    const out = { width: img.naturalWidth, height: img.naturalHeight, ...analyzePixels(img, img.naturalWidth, img.naturalHeight) }
    return out
  } finally {
    URL.revokeObjectURL(url)
  }
}

// Make a grid thumbnail (max 640 px wide, JPEG) from an image file.
export async function makeImageThumb(file, maxW = 640) {
  const { img, url } = await loadImage(file)
  try {
    const scale = Math.min(1, maxW / img.naturalWidth)
    const c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * scale)
    c.height = Math.round(img.naturalHeight * scale)
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Thumbnail failed'))), 'image/jpeg', 0.82))
  } finally {
    URL.revokeObjectURL(url)
  }
}

function loadVideo(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const v = document.createElement('video')
    v.muted = true
    v.preload = 'metadata'
    v.playsInline = true
    v.onloadedmetadata = () => resolve({ v, url })
    v.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('This video cannot be read by the browser (use H.264 MP4)'))
    }
    v.src = url
  })
}

export async function videoInfo(file) {
  const { v, url } = await loadVideo(file)
  try {
    const d = Math.round(v.duration * 10) / 10
    return { width: v.videoWidth, height: v.videoHeight, duration: isFinite(d) ? d : null }
  } finally {
    URL.revokeObjectURL(url)
  }
}

// Grab a frame ~1 s in: used as the poster/thumbnail and for colour analysis.
export async function videoPoster(file, maxW = 640) {
  const { v, url } = await loadVideo(file)
  try {
    await new Promise((res, rej) => {
      v.onseeked = () => res()
      v.onerror = () => rej(new Error('Could not read a video frame'))
      v.currentTime = Math.min(1, (v.duration || 1) / 2)
    })
    const scale = Math.min(1, maxW / v.videoWidth)
    const c = document.createElement('canvas')
    c.width = Math.round(v.videoWidth * scale)
    c.height = Math.round(v.videoHeight * scale)
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height)
    const colors = analyzePixels(c, c.width, c.height)
    const blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Poster failed'))), 'image/jpeg', 0.82))
    return { blob, colors }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function sha256(file) {
  const buf = await file.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', buf)
  return [...new Uint8Array(digest)].map((b) => hex(b)).join('')
}

export function extOf(file) {
  const e = (file.name.split('.').pop() || '').toLowerCase()
  if (e) return e
  return { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4' }[file.type] || 'bin'
}

export function qualityLabel(w, h) {
  if (!w || !h) return null
  const short = Math.min(w, h), long = Math.max(w, h)
  if (short >= 2160 || long >= 3840) return '4K'
  if (short >= 1080) return 'HD'
  return null
}
