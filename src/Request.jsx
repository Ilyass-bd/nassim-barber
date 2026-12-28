import { useEffect, useRef, useState } from 'react'
import config from '../site.config.json'
import { checkRequest, toTime, whatsappUrl } from '../shared/rules.js'
import { longDate, money } from './i18n.js'

export default function Request({ t, lang, barber, service, date, start, back }) {
  const [form, setForm] = useState({ name: '', phone: '', message: '', website: '' })
  const [errors, setErrors] = useState([])
  const [state, setState] = useState('edit')
  const heading = useRef(null)
  useEffect(() => { heading.current.focus({ preventScroll: true }) }, [state === 'ok'])

  const field = (name) => ({ name, value: form[name], onChange: (e) => setForm({ ...form, [name]: e.target.value }), 'aria-invalid': errors.includes(name) || undefined, 'aria-describedby': errors.includes(name) ? `err-${name}` : undefined })
  const problem = (name) => errors.includes(name) && <span className="error" id={`err-${name}`}>{t.errors[name]}</span>

  async function send(e) {
    e.preventDefault()
    const body = { ...form, barber: barber.id, service: service.id, date, start }
    const found = form.website ? [] : checkRequest(config, body).errors ?? []
    setErrors(found)
    if (found.length) return e.target.querySelector(`[name="${found[0]}"]`)?.focus()
    setState('sending')
    try {
      const reply = await fetch('/api/requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      setState(reply.ok ? 'ok' : reply.status === 429 ? 'tooMany' : reply.status === 409 ? 'taken' : 'failed')
    } catch {
      setState('failed')
    }
  }

  const summary = (
    <div className="summary">
      <p className="clock"><bdi dir="ltr">{toTime(start)}</bdi></p>
      <p><strong>{service.name[lang]}</strong>, <bdi>{money(service.price, lang)}</bdi><br />{longDate(date, lang)}<br />{barber.name[lang]}</p>
    </div>
  )

  return (
    <section className="request">
      <button className="link" onClick={() => back(state === 'ok')}>{t.back}</button>
      {state === 'ok' ? (
        <div className="card panel" role="status">
          <h2 ref={heading} tabIndex={-1}>{t.ok}</h2>
          {summary}
          <p>{t.okText}</p>
          <button className="button" onClick={() => back(true)}>{t.site}</button>
        </div>
      ) : (
        <form className="card panel" onSubmit={send} noValidate>
          <h2 ref={heading} tabIndex={-1}>{t.requestTitle} <b>{t.yourVisit}</b></h2>
          {summary}
          {problem('time')}
          <label>{t.name}<input autoComplete="name" {...field('name')} />{problem('name')}</label>
          <label>{t.phone}<input type="tel" dir="ltr" autoComplete="tel" placeholder={t.phoneHint} {...field('phone')} />{problem('phone')}</label>
          <label>{t.message}<textarea rows="2" maxLength="300" {...field('message')} /></label>
          <label className="trap" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" {...field('website')} /></label>
          {['failed', 'tooMany', 'taken'].includes(state) && <p className="error" role="alert">{t[state]} <a href={whatsappUrl(config.whatsappNumber, t.hello.replace('{s}', config.name))}>{t.ask}</a></p>}
          <button className="button" disabled={state === 'sending'}>{state === 'sending' ? t.sending : t.send}</button>
          <p className="muted">{t.noCard}</p>
        </form>
      )}
    </section>
  )
}
