import { useCallback, useEffect, useState } from 'react'
import config from '../site.config.json'
import { freeTimes, openDays, shopNow, toTime, whatsappUrl } from '../shared/rules.js'
import { longDate, money, strings, weekday } from './i18n.js'
import Request from './Request.jsx'
import Owner from './Owner.jsx'
import MadeBy from './MadeBy.jsx'

const languages = { fr: ['FR', 'Français'], en: ['EN', 'English'], ar: ['ع', 'العربية'] }
const read = (key) => { try { return localStorage.getItem(key) } catch { return null } }
const write = (key, value) => { try { localStorage.setItem(key, value) } catch { /* private browsing */ } }
const firstLang = () => [read('barber-lang'), ...navigator.languages].map((c) => c?.slice(0, 2)).find((c) => strings[c]) ?? 'fr'
// With no saved choice, the page follows the phone's light or dark setting.
const firstDark = () => (read('barber-theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark'
const SHOWN = 4

export default function App() {
  const [lang, setLang] = useState(firstLang)
  const [dark, setDark] = useState(firstDark)
  const [hash, setHash] = useState(location.hash)
  const [service, setService] = useState(config.services[0].id)
  const [day, setDay] = useState('')
  const [busy, setBusy] = useState([])
  const [unknown, setUnknown] = useState(false)
  const [picked, setPicked] = useState(null) // { barber, start }
  const [booking, setBooking] = useState(false)
  const [open, setOpen] = useState('') // barber whose full list of times is shown
  const t = strings[lang]
  const chosen = config.services.find((s) => s.id === service)
  const days = openDays(config)
  const times = (barber, date) => freeTimes(config, busy, barber, date, chosen.minutes)
  // Until the visitor chooses, show the first day that still has a free time.
  const date = day || days.find((d) => config.barbers.some((b) => times(b.id, d).length)) || days[0]
  const today = shopNow(config).date
  // A choice that stopped being free (another service, or taken meanwhile) is dropped.
  const pick = picked && times(picked.barber, date).includes(picked.start) ? picked : null

  const loadBusy = useCallback(async () => {
    try {
      const reply = await fetch('/api/busy')
      if (!reply.ok) throw new Error()
      setBusy(await reply.json())
      setUnknown(false)
    } catch { setUnknown(true) }
  }, [])

  useEffect(() => {
    const follow = () => { setHash(location.hash); setBooking(false) }
    window.addEventListener('hashchange', follow)
    return () => window.removeEventListener('hashchange', follow)
  }, [])
  useEffect(() => { if (hash !== '#/owner') loadBusy() }, [hash, loadBusy])
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    document.title = `${config.name}, ${config.tagline[lang]}`
  }, [lang])
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  }, [dark])

  const tools = (
    <div className="tools">
      <div role="group" aria-label={t.language} className="languages">
        {Object.entries(languages).map(([code, [label, full]]) => <button key={code} lang={code} aria-label={full} aria-pressed={lang === code} onClick={() => { setLang(code); write('barber-lang', code) }}>{label}</button>)}
      </div>
      <button className="theme" aria-label={t.darkMode} aria-pressed={dark} onClick={() => { setDark(!dark); write('barber-theme', dark ? 'light' : 'dark') }}>{dark ? '☀' : '☾'}</button>
    </div>
  )

  if (hash === '#/owner') return <Owner t={t} lang={lang} tools={tools} />

  const barber = pick && config.barbers.find((b) => b.id === pick.barber)

  return (
    <>
      <a className="skip" href="#times" onClick={(e) => { e.preventDefault(); setBooking(false); document.getElementById('times')?.focus() }}>{t.skip}</a>
      <header className="wrap">
        <div className="top">
          <span className="brand"><img src="/logo.svg" alt="" width="32" height="32" /><bdi>{config.name}</bdi></span>
          {tools}
        </div>
        {!booking && <><h1>{t.title} <strong>{t.titleBold}</strong></h1><div className="pole" aria-hidden="true" /></>}
      </header>

      <main className="wrap">
        {booking && pick ? (
          <Request t={t} lang={lang} barber={barber} service={chosen} date={date} start={pick.start} back={(sent) => { setBooking(false); if (sent) setPicked(null); loadBusy() }} />
        ) : (
          <section id="times" tabIndex={-1} aria-label={t.barbers}>
            <fieldset>
              <legend>{t.service}</legend>
              <div className="services">
                {config.services.map((s) => (
                  <label key={s.id} className="choice">
                    <input type="radio" name="service" checked={service === s.id} onChange={() => setService(s.id)} />
                    <b>{s.name[lang]}</b><span><bdi>{money(s.price, lang)}</bdi>, {t.minutes.replace('{n}', s.minutes)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>{t.day}</legend>
              <div className="days">
                {days.map((d) => (
                  <label key={d} className="choice">
                    <input type="radio" name="day" checked={date === d} onChange={() => { setDay(d); setPicked(null) }} aria-label={longDate(d, lang)} />
                    <span>{d === today ? t.today : weekday(d, lang)}</span><b>{Number(d.slice(8))}</b>
                  </label>
                ))}
              </div>
            </fieldset>
            {unknown && <p className="note" role="status">{t.busyUnknown}</p>}
            <ul className="barbers">
              {config.barbers.map((b) => {
                const all = times(b.id, date)
                const shown = open === b.id ? all : all.slice(0, SHOWN)
                return (
                  <li key={b.id} className="card">
                    <div className="who">
                      <span className="badge" style={{ background: b.color }} aria-hidden="true">{b.name[lang][0]}</span>
                      <div><h2>{b.name[lang]}</h2><p>{b.about[lang]}</p></div>
                    </div>
                    {all.length ? (
                      <div className="times">
                        {shown.map((start) => <button key={start} className="time" aria-pressed={pick?.barber === b.id && pick.start === start} aria-label={`${b.name[lang]}, ${toTime(start)}`} onClick={() => setPicked({ barber: b.id, start })}>{toTime(start)}</button>)}
                      </div>
                    ) : <p className="muted">{t.none}</p>}
                    {all.length > SHOWN && <button className="link" aria-expanded={open === b.id} onClick={() => setOpen(open === b.id ? '' : b.id)}>{open === b.id ? t.less : t.more}</button>}
                  </li>
                )
              })}
            </ul>
            <div className="bar" aria-live="polite">
              {pick
                ? <button className="button" onClick={() => { setBooking(true); window.scrollTo(0, 0) }}>{t.book.replace('{t}', toTime(pick.start)).replace('{b}', barber.name[lang]).replace('{p}', money(chosen.price, lang))}</button>
                : <p>{t.pick}</p>}
            </div>
          </section>
        )}

        <section className="info">
          <div>
            <h2>{t.hours}</h2>
            <p>{t.open.replace('{a}', config.hours.open).replace('{b}', config.hours.close)}</p>
          </div>
          <div>
            <h2>{t.find}</h2>
            <p>{config.address[lang]}</p>
            <div className="actions">
              <a className="button line" href={`tel:${config.phone.replaceAll(' ', '')}`}>{t.call} <bdi dir="ltr">{config.phone}</bdi></a>
              <a className="button line" href={whatsappUrl(config.whatsappNumber, t.hello.replace('{s}', config.name))} target="_blank" rel="noreferrer">{t.ask}</a>
            </div>
          </div>
        </section>
      </main>
      <footer className="wrap"><p>{t.sample}</p><a href="#/owner">{t.owner}</a><MadeBy lang={lang} /></footer>
    </>
  )
}
