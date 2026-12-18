// Menu (three-line button) + live content from the database. The HTML files already contain the default
// text, so the pages work even if this script or the database is unreachable.
import { renderMarkdown, pageHref } from './render.js'

const SUPABASE_URL = 'https://peebheatrozhkuqcfdye.supabase.co'
const SUPABASE_KEY = 'sb_publishable_hrk165GsPO9TumVbB6hzzw_NEEMOxNL' // public (publishable) key, same as in the app

const body = document.body
const isCustomPage = body.dataset.page === 'dynamic'
const slug = isCustomPage ? new URLSearchParams(location.search).get('p') || '' : body.dataset.slug || ''

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function renderMenu(pages) {
  const links = pages.map((p) =>
    '<a href="' + esc(pageHref(p.slug)) + '"' + (p.slug === slug ? ' class="active"' : '') + '>' + esc(p.title) + '</a>').join('')
  document.getElementById('menu-links').innerHTML = links
}

function wireDrawer() {
  const drawer = document.getElementById('drawer')
  const open = () => { drawer.classList.add('open'); drawer.setAttribute('aria-hidden', 'false') }
  const close = () => { drawer.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true') }
  document.getElementById('burger').addEventListener('click', open)
  drawer.querySelector('.shade').addEventListener('click', close)
  drawer.querySelector('.close').addEventListener('click', close)
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close() })
}

function fmt(d) {
  try { return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) } catch { return '' }
}

async function load() {
  const url = SUPABASE_URL + '/rest/v1/legal_pages?select=slug,title,body,sort_order,show_in_menu,updated_at&published=eq.true&order=sort_order.asc'
  const res = await fetch(url, { headers: { apikey: SUPABASE_KEY } })
  if (!res.ok) throw new Error('HTTP ' + res.status)
  return res.json()
}

wireDrawer()
load().then((rows) => {
  if (!Array.isArray(rows) || !rows.length) { if (isCustomPage) notFound(); return }
  renderMenu(rows.filter((r) => r.show_in_menu))
  const list = document.getElementById('page-list')
  if (list) list.innerHTML = rows.map((p) => '<a href="' + esc(pageHref(p.slug)) + '">' + esc(p.title) + '</a>').join('')
  if (!slug) return
  const page = rows.find((r) => r.slug === slug)
  if (!page) { if (isCustomPage) notFound(); return }
  document.title = page.title + ' · Wallique'
  document.getElementById('page-title').textContent = page.title
  document.getElementById('page-updated').textContent = 'Last updated: ' + fmt(page.updated_at)
  document.getElementById('page-body').innerHTML = renderMarkdown(page.body)
}).catch(() => { if (isCustomPage) notFound() })

function notFound() {
  document.getElementById('page-title').textContent = 'Page not found'
  document.getElementById('page-updated').textContent = ''
  document.getElementById('page-body').innerHTML = '<p>This page does not exist or is not published. <a href="index.html">Go to the home page</a>.</p>'
}
