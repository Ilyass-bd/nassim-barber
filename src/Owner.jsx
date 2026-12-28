import { useCallback, useEffect, useState } from 'react'
import config from '../site.config.json'
import { STEP, addDays, overlaps, shopNow, toMinutes, toTime, whatsappUrl } from '../shared/rules.js'
import { longDate, money } from './i18n.js'

const savedKey = () => { try { return sessionStorage.getItem('barber-key') ?? '' } catch { return '' } }
const opening = toMinutes(config.hours.open)
const closing = toMinutes(config.hours.close)
const slots = Array.from({ length: (closing - opening) / STEP }, (_, i) => opening + i * STEP)

export default function Owner({ t, lang, tools }) {
  const [key, setKey] = useState(savedKey)
  const [typed, setTyped] = useState('')
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('') // which part of the page asked for a time already taken
  const [offset, setOffset] = useState(0)
  const [blocking, setBlocking] = useState({ barber: config.barbers[0].id, start: opening, end: opening + STEP, message: '' })
  const date = addDays(shopNow(config).date, offset)
  const closed = config.hours.closedDays.includes(new Date(`${date}T12:00:00Z`).getUTCDay())
  const barberName = (id) => config.barbers.find((b) => b.id === id)?.name[lang] ?? id
  const serviceName = (id) => config.services.find((s) => s.id === id)?.name[lang] ?? id

  const api = useCallback((path, options) => fetch(`/api/owner/${path}`, { ...options, headers: { Authorization: `Bearer ${key}` } }), [key])
  const load = useCallback(async () => {
    if (!key) return
    try {
      const reply = await api('bookings')
      if (reply.status === 401) { setKey(''); setError(t.wrong); return }
      if (reply.status === 429) { setKey(''); setError(t.lockedOut); return }
      if (!reply.ok) throw new Error()
      setList(await reply.json())
      setError('')
      try { sessionStorage.setItem('barber-key', key) } catch { /* ignore */ }
    } catch { setError(t.loadError) }
  }, [api, key, t])
  useEffect(() => { load(); const timer = setInterval(load, 20000); return () => clearInterval(timer) }, [load])

  async function change(path, options) {
    setNotice('')
    const where = path === 'blocks' ? 'block' : 'requests'
    try {
      const reply = await api(path, options)
      if (reply.status === 409) setNotice(where)
      else if (!reply.ok) throw new Error()
      await load()
      return reply.ok
    } catch { setError(t.loadError) }
  }
  const answer = (b, status) => change(`bookings/${b.id}`, { method: 'PATCH', body: JSON.stringify({ status }) })

  async function addBlock(e) {
    e.preventDefault()
    if (await change('blocks', { method: 'POST', body: JSON.stringify({ ...blocking, date }) })) setBlocking({ ...blocking, message: '' })
  }

  if (!key) return (
    <main className="wrap signin">
      {tools}
      <h1>{t.owner}</h1>
      <form className="card panel" onSubmit={(e) => { e.preventDefault(); setError(''); setKey(typed) }}>
        <label>{t.password}<input type="password" autoComplete="current-password" value={typed} onChange={(e) => setTyped(e.target.value)} required /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button">{t.signIn}</button>
      </form>
      <p><a href="#">{t.site}</a></p>
    </main>
  )

  const all = list ?? []
  const waiting = all.filter((b) => b.status === 'new')
  const visits = all.filter((b) => b.status === 'confirmed' && b.date === date)
  const waitingToday = waiting.filter((b) => b.date === date)

  return (
    <main className="wrap owner">
      <div className="ownerhead">
        <a href="#">{t.site}</a>
        <button className="link" onClick={() => { try { sessionStorage.removeItem('barber-key') } catch { /* ignore */ } setKey(''); setList(null); setTyped('') }}>{t.signOut}</button>
        {tools}
      </div>
      {error && <p className="error" role="alert">{error} <button className="link" onClick={load}>{t.retry}</button></p>}
      {!list && !error && <p role="status">{t.loading}</p>}
      {list && <>
        <section aria-labelledby="requests">
          <h1 id="requests">{t.requests} ({waiting.length})</h1>
          {notice === 'requests' && <p className="error" role="alert">{t.clash}</p>}
          {!waiting.length && <p className="muted">{t.noRequests}</p>}
          <ul className="barbers">
            {waiting.map((b) => (
              <li key={b.id} className="card panel">
                <div className="summary">
                  <p className="clock"><bdi dir="ltr">{toTime(b.start)}</bdi></p>
                  <p><strong>{serviceName(b.service)}</strong>, <bdi>{money(b.price, lang)}</bdi><br />{longDate(b.date, lang)}<br />{barberName(b.barber)}</p>
                </div>
                <p><bdi>{b.name}</bdi></p>
                {b.message && <blockquote dir="auto">{b.message}</blockquote>}
                <div className="actions">
                  <a className="button line" href={`tel:${b.phone}`} dir="ltr">{b.phone}</a>
                  <a className="button line" href={whatsappUrl(`212${b.phone.slice(1)}`, '')} target="_blank" rel="noreferrer">WhatsApp</a>
                </div>
                <div className="actions">
                  <button className="button" onClick={() => answer(b, 'confirmed')}>{t.confirm}</button>
                  <button className="button line" onClick={() => answer(b, 'cancelled')}>{t.refuse}</button>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="planning">
          <h2 id="planning">{t.planning}</h2>
          <p className="date">{longDate(date, lang)}</p>
          <div className="pair">
            <button className="button line" disabled={offset === 0} onClick={() => setOffset(offset - 1)}>{t.earlier}</button>
            <button className="button line" disabled={offset === config.daysAhead - 1} onClick={() => setOffset(offset + 1)}>{t.later}</button>
          </div>
          {closed ? <p className="muted">{t.closed}</p> : <>
            <table>
              <thead><tr><th scope="col">{t.time}</th>{config.barbers.map((b) => <th scope="col" key={b.id}>{b.name[lang]}</th>)}</tr></thead>
              <tbody>
                {slots.map((start) => (
                  <tr key={start}>
                    <th scope="row"><bdi dir="ltr">{toTime(start)}</bdi></th>
                    {config.barbers.map((b) => {
                      const state = overlaps(visits, b.id, date, start, start + STEP) ? 'booked' : overlaps(waitingToday, b.id, date, start, start + STEP) ? 'waiting' : 'freeTime'
                      return <td key={b.id}><span className={state}><span className="hidden">{t[state]}</span></span></td>
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="key"><span><i className="freeTime" />{t.freeTime}</span><span><i className="booked" />{t.booked}</span><span><i className="waiting" />{t.waiting}</span></p>
          </>}
        </section>

        <section aria-labelledby="visits">
          <h2 id="visits">{t.visits}</h2>
          {!visits.length && <p className="muted">{t.noVisits}</p>}
          <ul className="rows">
            {visits.map((b) => (
              <li key={b.id}>
                <p><strong><bdi dir="ltr">{toTime(b.start)}</bdi> {barberName(b.barber)}</strong><br />
                  <span className="muted">{b.blocked ? `${t.blocked}${b.message ? `: ${b.message}` : ''}` : <><bdi>{b.name}</bdi>, {serviceName(b.service)}, <bdi dir="ltr">{b.phone}</bdi></>}</span></p>
                <button className="link" onClick={() => window.confirm(t.confirmCancel.replace('{n}', `${toTime(b.start)} ${barberName(b.barber)}`)) && (b.blocked ? change(`bookings/${b.id}`, { method: 'DELETE' }) : answer(b, 'cancelled'))}>{t.cancel}</button>
              </li>
            ))}
          </ul>
        </section>

        {!closed && <section aria-labelledby="block">
          <h2 id="block">{t.blockTitle}</h2>
          <p className="muted">{t.blockHelp}</p>
          <form className="card panel" onSubmit={addBlock}>
            <label>{t.barber}<select value={blocking.barber} onChange={(e) => setBlocking({ ...blocking, barber: e.target.value })}>{config.barbers.map((b) => <option key={b.id} value={b.id}>{b.name[lang]}</option>)}</select></label>
            <div className="pair">
              <label>{t.from}<select value={blocking.start} onChange={(e) => { const start = Number(e.target.value); setBlocking({ ...blocking, start, end: Math.max(blocking.end, start + STEP) }) }}>{slots.map((m) => <option key={m} value={m}>{toTime(m)}</option>)}</select></label>
              <label>{t.to}<select value={blocking.end} onChange={(e) => setBlocking({ ...blocking, end: Number(e.target.value) })}>{slots.map((m) => m + STEP).filter((m) => m > blocking.start).map((m) => <option key={m} value={m}>{toTime(m)}</option>)}</select></label>
            </div>
            <label>{t.note}<input maxLength="100" value={blocking.message} onChange={(e) => setBlocking({ ...blocking, message: e.target.value })} /></label>
            {notice === 'block' && <p className="error" role="alert">{t.clash}</p>}
            <button className="button">{t.blockSend}</button>
          </form>
        </section>}
      </>}
    </main>
  )
}
