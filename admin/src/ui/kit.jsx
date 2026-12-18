import { useEffect } from 'react'

export function Banner({ kind = 'info', children }) {
  return <div className={'banner ' + kind}>{children}</div>
}

export function Empty({ children }) {
  return <div className="card muted empty">{children}</div>
}

export function Spinner({ label = 'Loading…' }) {
  return <div className="muted pad">{label}</div>
}

export function StatCard({ label, value, hint }) {
  return (
    <div className="stat">
      <div className="stat-v">{value === null || value === undefined ? 'Not available' : value}</div>
      <div className="stat-l">{label}</div>
      {hint && <div className="stat-h">{hint}</div>}
    </div>
  )
}

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return (
    <div className="modal-back" onClick={onClose}>
      <div className={'modal' + (wide ? ' wide' : '')} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <div className="row between">
          <h2>{title}</h2>
          <button className="btn small" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Pager({ page, pageSize, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return (
    <div className="row between pager">
      <button className="btn small" disabled={page <= 0} onClick={() => onPage(page - 1)}>← Prev</button>
      <span className="muted small">Page {page + 1} of {pages} · {total} total</span>
      <button className="btn small" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>Next →</button>
    </div>
  )
}

export function Thumb({ w, size = 'md' }) {
  const src = w.thumbnail_url || w.media_url
  return src ? <img src={src} alt="" className={'thumb ' + size} loading="lazy" /> : <div className={'thumb ' + size} />
}

export function MoveButtons({ index, count, onMove }) {
  return (
    <span className="row">
      <button className="btn small" disabled={index === 0} onClick={() => onMove(index, index - 1)} aria-label="Move up">↑</button>
      <button className="btn small" disabled={index === count - 1} onClick={() => onMove(index, index + 1)} aria-label="Move down">↓</button>
    </span>
  )
}
