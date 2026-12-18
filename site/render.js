// Tiny, safe Markdown subset used for policy pages: # ## ### headings, "- " lists, **bold**, [text](link), paragraphs.
// Everything is HTML-escaped first, so page text can never inject markup or scripts.
// Shared by the website (this folder) — the admin panel has its own copy in admin/src/lib/markdown.js.

export const DEFAULT_SLUGS = [
  'privacy-policy', 'terms-of-service', 'data-deletion', 'copyright-dmca', 'disclaimer',
  'content-license', 'about-us', 'contact-us', 'open-source-licenses'
]

// Default pages have their own file (<slug>.html); pages added later open through page.html?p=<slug>.
export function pageHref(slug) {
  return DEFAULT_SLUGS.includes(slug) ? slug + '.html' : 'page.html?p=' + encodeURIComponent(slug)
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function inline(text) {
  let t = esc(text)
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, href) => {
    href = href.replace(/&amp;/g, '&')
    let url = null
    if (/^https?:\/\//i.test(href) || /^mailto:/i.test(href)) url = href
    else if (/^[a-z0-9-]+$/.test(href)) url = pageHref(href)
    if (!url) return label
    const ext = /^https?:/i.test(url)
    return '<a href="' + esc(url) + '"' + (ext ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' + label + '</a>'
  })
  // bare email addresses become mailto links
  t = t.replace(/(^|[\s(>])([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, '$1<a href="mailto:$2">$2</a>')
  return t
}

export function renderMarkdown(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n')
  const out = []
  let para = []
  let list = null
  let ordered = false
  const flushPara = () => { if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = [] } }
  const flushList = () => {
    if (list) {
      const tag = ordered ? 'ol' : 'ul'
      out.push('<' + tag + '>' + list.map((i) => '<li>' + inline(i) + '</li>').join('') + '</' + tag + '>')
      list = null
    }
  }
  for (const raw of lines) {
    const line = raw.trimEnd()
    let m
    if (!line.trim()) { flushPara(); flushList(); continue }
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) {
      flushPara(); flushList()
      const lvl = Math.max(2, m[1].length) // the page title is the h1
      out.push('<h' + lvl + '>' + inline(m[2]) + '</h' + lvl + '>')
    } else if ((m = line.match(/^\s*([-*]|\d+\.)\s+(.*)$/))) {
      flushPara()
      const isOrdered = /\d/.test(m[1])
      if (list && ordered !== isOrdered) flushList()
      if (!list) { list = []; ordered = isOrdered }
      list.push(m[2])
    } else {
      flushList()
      para.push(line.trim())
    }
  }
  flushPara(); flushList()
  return out.join('\n')
}
