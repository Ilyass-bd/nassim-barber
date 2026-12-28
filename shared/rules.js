// Rules used by both the page and the server.
// Times are minutes after midnight, so 14:30 is 870. A visit uses the time from start up to end.
export const STEP = 30
const LEAD = 30 // no booking less than half an hour ahead

/** Moroccan mobile or landline, written 06…, +212 6… or 00212 6…; returns 0XXXXXXXXX or null. */
export function cleanPhone(value) {
  const digits = String(value ?? '').replace(/[\s.()-]/g, '').replace(/^(\+|00)212/, '0')
  return /^0[5-7]\d{8}$/.test(digits) ? digits : null
}

export const addDays = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
export const toMinutes = (time) => { const [h, m] = String(time).split(':').map(Number); return h * 60 + m }
export const toTime = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

/** The shop's date and time now, whatever the visitor's phone is set to. */
export function shopNow(config, now = Date.now()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: config.timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(now).map((p) => [p.type, p.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}

/** The days a customer can choose: from today, without the weekly closing day. */
export function openDays(config, now = Date.now()) {
  const first = shopNow(config, now).date
  return Array.from({ length: config.daysAhead }, (_, i) => addDays(first, i))
    .filter((d) => !config.hours.closedDays.includes(new Date(`${d}T12:00:00Z`).getUTCDay()))
}

export const overlaps = (rows, barber, date, start, end) => rows.some((r) => r.barber === barber && r.date === date && start < r.end && r.start < end)

/** Start times a barber can still take that day for a visit of that length. */
export function freeTimes(config, busy, barber, date, minutes, now = Date.now()) {
  if (!openDays(config, now).includes(date)) return []
  const clock = shopNow(config, now)
  const times = []
  for (let start = toMinutes(config.hours.open); start + minutes <= toMinutes(config.hours.close); start += STEP) {
    if (date === clock.date && start < clock.minutes + LEAD) continue
    if (!overlaps(busy, barber, date, start, start + minutes)) times.push(start)
  }
  return times
}

/** A request: { request } when it is complete, otherwise { errors: [field] }. */
export function checkRequest(config, body, now = Date.now()) {
  const barber = config.barbers.find((b) => b.id === body?.barber)
  const service = config.services.find((s) => s.id === body?.service)
  const time = barber && service && freeTimes(config, [], barber.id, body?.date, service.minutes, now).includes(body?.start)
  const name = String(body?.name ?? '').trim().slice(0, 60)
  const phone = cleanPhone(body?.phone)
  const errors = [!barber && 'barber', !service && 'service', !time && 'time', !name && 'name', !phone && 'phone'].filter(Boolean)
  if (errors.length) return { errors }
  // Length and price come from the settings, never from the browser.
  return { request: { barber: barber.id, service: service.id, date: body.date, start: body.start, end: body.start + service.minutes, price: service.price, name, phone, message: String(body.message ?? '').trim().slice(0, 300) } }
}

export const whatsappUrl = (number, text) => `https://wa.me/${number.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`
