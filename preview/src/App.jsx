import { useEffect, useState } from 'react'

const URL = 'https://peebheatrozhkuqcfdye.supabase.co'
const KEY = 'sb_publishable_hrk165GsPO9TumVbB6hzzw_NEEMOxNL'
const SUBS = ['All', 'Live', 'Most downloaded']
const TABS = [['home', 'Home'], ['myspace', 'My Space'], ['settings', 'Settings']]

export default function App() {
  const [walls, setWalls] = useState([])
  const [tab, setTab] = useState('home')
  const [sub, setSub] = useState(0)
  const [open, setOpen] = useState(null)
  const [favs, setFavs] = useState([])

  useEffect(() => {
    fetch(URL + '/rest/v1/wallpapers?select=*&published=eq.true&order=created_at.desc', {
      headers: { apikey: KEY }
    })
      .then((r) => r.json())
      .then((d) => setWalls(Array.isArray(d) ? d : []))
      .catch(() => setWalls([]))
  }, [])

  const toggleFav = (id) =>
    setFavs((f) => (f.includes(id) ? f.filter((x) => x !== id) : [id, ...f]))

  let list = walls
  if (sub === 1) list = walls.filter((w) => w.type === 'live')
  if (sub === 2) list = [...walls].sort((a, b) => (b.downloads || 0) - (a.downloads || 0))

  const Grid = ({ items }) =>
    items.length === 0 ? (
      <p className="empty">No wallpapers yet</p>
    ) : (
      <div className="grid">
        {items.map((w) => (
          <div className="card" key={w.id} onClick={() => setOpen(w)}>
            <img src={w.thumbnail_url || w.media_url} alt="" />
            {w.type === 'live' && <span className="live">LIVE</span>}
            <button
              className={'heart' + (favs.includes(w.id) ? ' on' : '')}
              onClick={(e) => { e.stopPropagation(); toggleFav(w.id) }}
            >
              ♥
            </button>
          </div>
        ))}
      </div>
    )

  if (open) {
    return (
      <div className="phone detail">
        <img className="full" src={open.type === 'live' ? open.thumbnail_url : open.media_url} alt="" />
        <button className="back" onClick={() => setOpen(null)}>Back</button>
        <div className="panel">
          <h2>{open.name}</h2>
          <p className="muted">{(open.category || '') + '  •  ' + (open.type === 'live' ? 'Live' : 'Static')}</p>
          <div className="row">
            <button className="btn" onClick={() => toggleFav(open.id)}>{favs.includes(open.id) ? 'Saved' : 'Save'}</button>
          </div>
          <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
            Web preview only. Downloading and setting wallpapers is done in the Wallique Android app.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="phone">
      <div className="content">
        {tab === 'home' && (
          <>
            <div className="top">
              <h1>Wallique</h1>
              <div className="subs">
                {SUBS.map((s, i) => (
                  <span key={s} className={i === sub ? 'sub on' : 'sub'} onClick={() => setSub(i)}>{s}</span>
                ))}
              </div>
            </div>
            <Grid items={list} />
          </>
        )}
        {tab === 'myspace' && (
          <>
            <div className="title"><h1>My Space</h1><p className="muted">Favorites (kept in this browser tab only)</p></div>
            <Grid items={walls.filter((w) => favs.includes(w.id))} />
          </>
        )}
        {tab === 'settings' && (
          <>
            <div className="title"><h1>Settings</h1><p className="muted">Web preview</p></div>
            <p className="muted" style={{ padding: '0 20px' }}>This is a read-only web preview of the live catalogue. Settings, downloads, folders and the automatic changer exist only in the Android app.</p>
          </>
        )}
      </div>
      <nav className="bar">
        {TABS.map(([k, l]) => (
          <div key={k} className={tab === k ? 'item on' : 'item'} onClick={() => setTab(k)}>{l}</div>
        ))}
      </nav>
    </div>
  )
}
