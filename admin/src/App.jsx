import { useEffect, useState, useCallback } from 'react'
import { supabase } from './supabase'
import { SchemaContext, detectSchema } from './lib/schema'
import { Banner, Spinner } from './ui/kit'
import Overview from './pages/Overview'
import Wallpapers from './pages/Wallpapers'
import Upload from './pages/Upload'
import Categories from './pages/Categories'
import Collections from './pages/Collections'
import Daily from './pages/Daily'
import Analytics from './pages/Analytics'
import Reports from './pages/Reports'
import Settings from './pages/Settings'
import LegalPages from './pages/LegalPages'
import defaultPages from '../../legal/pages.json'
import { pageHref } from './lib/markdown'

const NAV = [
  ['overview', 'Overview', Overview],
  ['wallpapers', 'Wallpapers', Wallpapers],
  ['upload', 'Upload', Upload],
  ['categories', 'Categories', Categories],
  ['collections', 'Collections', Collections],
  ['daily', 'Daily Wallpaper', Daily],
  ['analytics', 'Analytics', Analytics],
  ['reports', 'Reports', Reports],
  ['legal', 'Legal Pages', LegalPages],
  ['settings', 'App Settings', Settings]
]

export default function App() {
  const [session, setSession] = useState(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  if (!ready) return <div className="center">Loading…</div>
  return session ? <Gate /> : <Login />
}

function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setErr('')
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setErr(error.message)
    setBusy(false)
  }

  return (
    <div className="center">
      <form className="card login" onSubmit={submit}>
        <h1>WALLIQUE</h1>
        <p className="muted">Admin panel</p>
        <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
        <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
        {err && <p className="err">{err}</p>}
        <button className="btn gold" disabled={busy}>{busy ? 'Please wait…' : 'Login'}</button>
      </form>
    </div>
  )
}

// Checks (server-side, via public.is_admin()) that this account is really an admin.
function Gate() {
  const [schema, setSchema] = useState(null)
  useEffect(() => { detectSchema().then(setSchema) }, [])

  if (!schema) return <div className="center">Checking access…</div>
  if (schema.admin === 'denied') {
    return (
      <div className="center">
        <div className="card login">
          <h1>No access</h1>
          <p className="muted">This account is signed in but is not on the admin list. Ask the project owner to add it (see SETUP_AND_BUILD_GUIDE.md, step “Make yourself admin”).</p>
          <button className="btn" onClick={() => supabase.auth.signOut()}>Log out</button>
        </div>
      </div>
    )
  }
  return (
    <SchemaContext.Provider value={schema}>
      <Dashboard schema={schema} />
    </SchemaContext.Provider>
  )
}

function Dashboard({ schema }) {
  // hash looks like "#wallpapers" or "#legal/privacy-policy"
  const parse = (h) => { const [t, s] = (h || '').replace(/^#/, '').split('/'); return [NAV.some((n) => n[0] === t) ? t : 'overview', s || ''] }
  const [route, setRoute] = useState(() => parse(window.location.hash))
  const [menuOpen, setMenuOpen] = useState(false)
  const [legal, setLegal] = useState(defaultPages.map((p) => ({ slug: p.slug, title: p.title })))
  const [tab, sub] = route
  const go = useCallback((t) => { window.location.hash = t; setRoute(parse(t)); setMenuOpen(false); window.scrollTo(0, 0) }, [])
  useEffect(() => {
    const h = () => setRoute(parse(window.location.hash))
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  const loadLegal = useCallback(() => {
    if (!schema.v4) return
    supabase.from('legal_pages').select('slug,title,show_in_menu,published').order('sort_order', { ascending: true })
      .then(({ data }) => { if (data) setLegal(data.map((p) => ({ slug: p.slug, title: p.title, hidden: !p.show_in_menu || !p.published }))) })
  }, [schema.v4])
  useEffect(() => { loadLegal() }, [loadLegal])
  const Page = NAV.find((n) => n[0] === tab)[2]
  const tabLabel = NAV.find((n) => n[0] === tab)[1]

  return (
    <div className="shell">
      <aside className="side">
        <h1>WALLIQUE</h1>
        <nav className="nav">
          {NAV.map(([k, l]) => (
            <button key={k} className={tab === k ? 'active' : ''} onClick={() => go(k)}>{l}</button>
          ))}
        </nav>
        <button className="btn small logout" onClick={() => supabase.auth.signOut()}>Logout</button>
      </aside>
      <main className="main">
        <div className="topbar">
          <button className="burger" aria-label="Open menu" onClick={() => setMenuOpen(true)}><span /><span /><span /></button>
          <div className="grow">{tabLabel}</div>
        </div>
        <div className={'drawer' + (menuOpen ? ' open' : '')} aria-hidden={!menuOpen}>
          <div className="shade" onClick={() => setMenuOpen(false)} />
          <nav aria-label="Menu">
            <button className="close" aria-label="Close menu" onClick={() => setMenuOpen(false)}>×</button>
            <h4>Legal &amp; policy pages</h4>
            {legal.map((p) => (
              <button key={p.slug} className={'item' + (tab === 'legal' && sub === p.slug ? ' active' : '')} onClick={() => go('legal/' + p.slug)}>
                {p.title}{p.hidden && <small>hidden or draft</small>}
              </button>
            ))}
            <button className="item" onClick={() => go('legal/new')}>+ Add new page</button>
            <button className="item" onClick={() => go('legal')}>Manage all pages</button>
            <h4>Website</h4>
            <a className="item" href="../" target="_blank" rel="noopener noreferrer">Open website ↗</a>
            <a className="item" href={'../' + pageHref('privacy-policy')} target="_blank" rel="noopener noreferrer">Privacy Policy (public link) ↗</a>
            <h4>Account</h4>
            <button className="item" onClick={() => supabase.auth.signOut()}>Logout</button>
          </nav>
        </div>
        {schema.admin === 'legacy' && (
          <Banner kind="warn">
            <b>Security migration not applied.</b> Any signed-in user can currently edit content. Run{' '}
            <code>supabase/migrations/001_admin_access.sql</code> and <code>002_foundation.sql</code> (see SETUP_AND_BUILD_GUIDE.md).
          </Banner>
        )}
        {schema.admin === 'error' && <Banner kind="warn">Could not verify admin status. Check your connection and reload.</Banner>}
        {!schema.v2 && schema.admin !== 'legacy' && (
          <Banner kind="warn">Backend migration <code>002_foundation.sql</code> has not been applied. Analytics, metadata and reports are unavailable until it is.</Banner>
        )}
        {schema.v3 && !schema.v4 && tab !== 'legal' && (
          <Banner kind="warn">Backend migration <code>004_legal_pages.sql</code> has not been applied. The Legal pages manager is unavailable until it is.</Banner>
        )}
        {schema.v2 && !schema.v3 && (
          <Banner kind="warn">Backend migration <code>003_discovery.sql</code> has not been applied. Collections, Daily Wallpaper and Settings are unavailable until it is.</Banner>
        )}
        <Page go={go} sub={sub} onLegalChanged={loadLegal} />
      </main>
    </div>
  )
}
