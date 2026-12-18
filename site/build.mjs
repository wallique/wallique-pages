// Builds the static website into site/dist:
//   index.html, <slug>.html for every default page (text baked in from legal/pages.json),
//   page.html (renders pages added later in the admin panel), 404.html, style.css, app.js, render.js
// Run:  node site/build.mjs
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderMarkdown, pageHref } from './render.js'

const here = dirname(fileURLToPath(import.meta.url))
const dist = join(here, 'dist')
const pages = JSON.parse(readFileSync(join(here, '..', 'legal', 'pages.json'), 'utf8')).sort((a, b) => a.sort_order - b.sort_order)
// Shown until the live version loads. Change it when you change legal/pages.json.
const BAKED_DATE = '18 December 2026'

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const menu = (active) => pages.map((p) => `<a href="${esc(pageHref(p.slug))}"${p.slug === active ? ' class="active"' : ''}>${esc(p.title)}</a>`).join('')

function shell({ title, bodyAttrs, main, active }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="Wallique: premium HD and live wallpapers for Android.">
<link rel="icon" href="logo.png">
<link rel="stylesheet" href="style.css">
</head>
<body ${bodyAttrs}>
<header class="top">
  <a class="brand" href="index.html"><img src="logo.png" alt="">WALLIQUE</a>
  <button class="burger" id="burger" aria-label="Open menu"><span></span><span></span><span></span></button>
</header>
<div class="drawer" id="drawer" aria-hidden="true">
  <div class="shade"></div>
  <nav aria-label="Pages">
    <button class="close" aria-label="Close menu">×</button>
    <h2>Wallique</h2>
    <a href="index.html">Home</a>
    <h2>Policies &amp; info</h2>
    <div id="menu-links">${menu(active)}</div>
  </nav>
</div>
<main>
${main}
</main>
<footer>© Wallique · <a href="mailto:contactwallique@gmail.com">contactwallique@gmail.com</a></footer>
<script type="module" src="app.js"></script>
</body>
</html>
`
}

const pageMain = (title, bodyHtml, date) => `<h1 id="page-title">${esc(title)}</h1>
<div class="updated" id="page-updated">Last updated: ${esc(date)}</div>
<div id="page-body">
${bodyHtml}
</div>`

rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })

for (const p of pages) {
  writeFileSync(join(dist, p.slug + '.html'), shell({
    title: p.title + ' · Wallique',
    bodyAttrs: `data-slug="${esc(p.slug)}"`,
    main: pageMain(p.title, renderMarkdown(p.body), BAKED_DATE),
    active: p.slug
  }))
}

writeFileSync(join(dist, 'page.html'), shell({
  title: 'Wallique',
  bodyAttrs: 'data-page="dynamic"',
  main: pageMain('Loading…', '<p>Loading…</p>', '').replace('Last updated: ', ''),
  active: ''
}))
writeFileSync(join(dist, '404.html'), shell({
  title: 'Page not found · Wallique',
  bodyAttrs: '',
  main: '<h1>Page not found</h1><p>This page does not exist. <a href="index.html">Go to the home page</a>.</p>',
  active: ''
}))

const cards = pages.map((p) => `<a href="${esc(pageHref(p.slug))}">${esc(p.title)}</a>`).join('\n')
writeFileSync(join(dist, 'index.html'), shell({
  title: 'Wallique · Premium wallpapers for Android',
  bodyAttrs: '',
  main: `<section class="hero">
<h1>Wallique</h1>
<p>Discover stunning HD wallpapers and live video wallpapers for every mood.</p>
</section>
<h2>Policies &amp; information</h2>
<div class="cards" id="page-list">
${cards}
</div>`,
  active: ''
}))

for (const f of ['style.css', 'app.js', 'render.js']) copyFileSync(join(here, f), join(dist, f))
const logo = join(here, '..', 'app', 'src', 'main', 'res', 'drawable-nodpi', 'wallique_logo.png')
if (existsSync(logo)) copyFileSync(logo, join(dist, 'logo.png'))
writeFileSync(join(dist, '.nojekyll'), '')
console.log('Built ' + (pages.length + 3) + ' pages into ' + dist)
