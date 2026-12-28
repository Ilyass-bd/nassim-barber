// The server: a Cloudflare Worker with a D1 (SQLite) database. It only handles /api/*.
import { guard } from './guard.js'
import config from '../site.config.json' with { type: 'json' }
import { STEP, checkRequest, openDays, shopNow, toMinutes } from '../shared/rules.js'

const day = 86_400_000
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const sha256 = async (value) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))

// Requests stay "new" and block nothing. Only "confirmed" rows take a barber's time.
const overlapping = `SELECT 1 FROM bookings AS other WHERE other.status = 'confirmed' AND other.barber = ? AND other.day = ? AND other.start_min < ? AND ? < other.end_min`

/** Compares hashes so the answer time does not reveal the password. */
async function isOwner(request, env) {
  if (!env.OWNER_KEY) return false
  const given = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '')
  const [a, b] = await Promise.all([sha256(given), sha256(env.OWNER_KEY)])
  return a.reduce((diff, byte, i) => diff | (byte ^ b[i]), 0) === 0
}

const readBody = async (request) => {
  const raw = await request.text()
  if (raw.length > 4_000) return null
  try { return JSON.parse(raw) } catch { return null }
}

async function create(request, env, now) {
  const body = await readBody(request)
  // Robots fill the hidden field; they are told all went well and nothing is saved.
  if (body?.website) return json({ ok: true }, 201)
  const { request: entry, errors } = checkRequest(config, body, now)
  if (errors) return json({ error: 'invalid', fields: errors }, 400)

  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM bookings WHERE phone = ? AND created_at > ?').bind(entry.phone, now - 600_000).first()
  if (recent.n >= 3) return json({ error: 'too-many' }, 429)
  if (await env.DB.prepare(overlapping).bind(entry.barber, entry.date, entry.end, entry.start).first()) return json({ error: 'taken' }, 409)

  // Personal details are not kept for ever.
  await env.DB.prepare('DELETE FROM bookings WHERE created_at < ?').bind(now - 180 * day).run()
  await env.DB.prepare('INSERT INTO bookings (created_at, status, barber, day, start_min, end_min, phone, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(now, 'new', entry.barber, entry.date, entry.start, entry.end, entry.phone, JSON.stringify(entry)).run()
  return json({ ok: true }, 201)
}

/** The owner closes a barber's time for a walk-in, a phone booking or a break. */
async function block(request, env, now) {
  const body = await readBody(request)
  const barber = config.barbers.find((b) => b.id === body?.barber)
  const { date, start, end } = body ?? {}
  const fits = Number.isInteger(start) && Number.isInteger(end) && start % STEP === 0 && end % STEP === 0
    && start >= toMinutes(config.hours.open) && end <= toMinutes(config.hours.close) && start < end
  if (!barber || !fits || !openDays(config, now).includes(date)) return json({ error: 'invalid' }, 400)
  const data = JSON.stringify({ blocked: true, message: String(body.message ?? '').trim().slice(0, 100) })
  const row = await env.DB.prepare(`INSERT INTO bookings (created_at, status, barber, day, start_min, end_min, phone, data)
    SELECT ?, 'confirmed', ?, ?, ?, ?, '', ? WHERE NOT EXISTS (${overlapping}) RETURNING id`)
    .bind(now, barber.id, date, start, end, data, barber.id, date, end, start).first()
  return row ? json(row, 201) : json({ error: 'taken' }, 409)
}

async function setStatus(request, env, id) {
  const { status } = await readBody(request) ?? {}
  if (status !== 'confirmed' && status !== 'cancelled') return json({ error: 'invalid' }, 400)
  const found = await env.DB.prepare('SELECT barber, day, start_min, end_min FROM bookings WHERE id = ?').bind(id).first()
  if (!found) return json({ error: 'not-found' }, 404)
  // One statement, so two confirmations at the same moment cannot both take the time.
  const row = status === 'cancelled'
    ? await env.DB.prepare(`UPDATE bookings SET status = 'cancelled' WHERE id = ? RETURNING id, status`).bind(id).first()
    : await env.DB.prepare(`UPDATE bookings SET status = 'confirmed' WHERE id = ? AND NOT EXISTS (${overlapping} AND other.id <> ?) RETURNING id, status`)
      .bind(id, found.barber, found.day, found.end_min, found.start_min, id).first()
  return row ? json(row) : json({ error: 'taken' }, 409)
}

export async function handle(request, env, now = Date.now()) {
  const { pathname } = new URL(request.url)
  const route = `${request.method} ${pathname}`
  if (route === 'POST /api/requests') return create(request, env, now)
  if (route === 'GET /api/busy') {
    // Public: which times are taken. No names, no phones.
    const { results } = await env.DB.prepare(`SELECT barber, day AS date, start_min AS start, end_min AS "end" FROM bookings WHERE status = 'confirmed' AND day >= ?`).bind(shopNow(config, now).date).all()
    return json(results)
  }

  if (pathname.startsWith('/api/owner/')) {
    if (!(await isOwner(request, env))) return json({ error: 'password' }, 401)
    if (route === 'GET /api/owner/bookings') {
      const { results } = await env.DB.prepare('SELECT id, status, barber, day, start_min, end_min, data FROM bookings WHERE day >= ? ORDER BY day, start_min LIMIT 500').bind(shopNow(config, now).date).all()
      return json(results.map((r) => ({ ...JSON.parse(r.data), id: r.id, status: r.status, barber: r.barber, date: r.day, start: r.start_min, end: r.end_min })))
    }
    if (route === 'POST /api/owner/blocks') return block(request, env, now)
    const one = route.match(/^(PATCH|DELETE) \/api\/owner\/bookings\/(\d+)$/)
    if (one?.[1] === 'PATCH') return setStatus(request, env, Number(one[2]))
    if (one) {
      await env.DB.prepare('DELETE FROM bookings WHERE id = ?').bind(Number(one[2])).run()
      return json({ ok: true })
    }
  }
  return json({ error: 'not-found' }, 404)
}

export default { fetch: (request, env) => guard('nassim-barber', request, env, () => handle(request, env)) }
