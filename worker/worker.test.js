// Runs the server against a real SQLite database in memory, shaped like Cloudflare D1.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { handle } from './index.js'
import config from '../site.config.json' with { type: 'json' }
import { freeTimes, openDays, shopNow } from '../shared/rules.js'
import { strings } from '../src/i18n.js'

function env() {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'))
  const prepare = (sql) => {
    let values = []
    const statement = {
      bind: (...v) => { values = v; return statement },
      first: async () => db.prepare(sql).get(...values) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...values) }),
      run: async () => db.prepare(sql).run(...values),
    }
    return statement
  }
  return { DB: { prepare }, OWNER_KEY: 'test-only-key' }
}

// Friday 25 December 2026, 13:00 in Morocco.
const noon = Date.parse('2026-12-25T12:00:00Z')
const call = (e, method, path, body, key) => handle(new Request(`http://test${path}`, {
  method, body: body && JSON.stringify(body), headers: key ? { Authorization: `Bearer ${key}` } : {},
}), e, noon)
const owner = (e, method, path, body) => call(e, method, `/api/owner/${path}`, body, 'test-only-key')
const at = (h, m = 0) => h * 60 + m
const entry = { name: 'Test', phone: '+212 6 00 00 00 00', barber: 'karim', service: 'both', date: '2026-12-26', start: at(15) }
const other = { ...entry, phone: '0611111111', service: 'cut', start: at(15, 30) }
const list = async (e) => (await owner(e, 'GET', 'bookings')).json()
const busy = async (e) => (await call(e, 'GET', '/api/busy')).json()

test('a request blocks nothing until the owner confirms it', async () => {
  const e = env()
  assert.equal((await call(e, 'POST', '/api/requests', entry)).status, 201)
  assert.equal((await call(e, 'POST', '/api/requests', other)).status, 201)
  assert.deepEqual(await busy(e), [])
  const [first, second] = await list(e)
  assert.deepEqual([first.phone, first.end, first.price, first.status], ['0600000000', at(16), 70, 'new'])
  assert.equal((await owner(e, 'PATCH', `bookings/${first.id}`, { status: 'confirmed' })).status, 200)
  // Public availability carries no personal details.
  assert.deepEqual(await busy(e), [{ barber: 'karim', date: '2026-12-26', start: at(15), end: at(16) }])
  // The second request overlaps the first: it can be neither confirmed nor sent again.
  assert.equal((await owner(e, 'PATCH', `bookings/${second.id}`, { status: 'confirmed' })).status, 409)
  assert.equal((await call(e, 'POST', '/api/requests', { ...other, phone: '0622222222' })).status, 409)
  // The next half hour and another barber are free.
  assert.equal((await call(e, 'POST', '/api/requests', { ...other, start: at(16) })).status, 201)
  assert.equal((await call(e, 'POST', '/api/requests', { ...other, barber: 'hamza' })).status, 201)
  await owner(e, 'PATCH', `bookings/${first.id}`, { status: 'cancelled' })
  assert.deepEqual(await busy(e), [])
})

test('the owner can block a time and free it', async () => {
  const e = env()
  const pause = { barber: 'yassine', date: '2026-12-26', start: at(13), end: at(14), message: 'lunch' }
  const made = await owner(e, 'POST', 'blocks', pause)
  assert.equal(made.status, 201)
  assert.equal((await owner(e, 'POST', 'blocks', pause)).status, 409)
  assert.equal((await owner(e, 'POST', 'blocks', { ...pause, end: pause.start })).status, 400)
  assert.equal((await owner(e, 'POST', 'blocks', { ...pause, start: at(8) })).status, 400)
  await owner(e, 'DELETE', `bookings/${(await made.json()).id}`)
  assert.deepEqual(await busy(e), [])
})

test('only the owner reads or changes bookings', async () => {
  const e = env()
  assert.equal((await call(e, 'GET', '/api/owner/bookings')).status, 401)
  assert.equal((await call(e, 'GET', '/api/owner/bookings', null, 'wrong')).status, 401)
  assert.equal((await call(e, 'POST', '/api/owner/blocks', {})).status, 401)
  assert.equal((await call({ DB: e.DB }, 'GET', '/api/owner/bookings', null, '')).status, 401)
})

test('bad or repeated requests are refused, robots are ignored', async () => {
  const e = env()
  const bad = await call(e, 'POST', '/api/requests', { name: ' ', phone: '1', barber: 'x', service: 'x' })
  assert.deepEqual((await bad.json()).fields, ['barber', 'service', 'time', 'name', 'phone'])
  await call(e, 'POST', '/api/requests', { ...entry, website: 'spam' })
  assert.equal((await list(e)).length, 0)
  for (let i = 0; i < 3; i++) await call(e, 'POST', '/api/requests', entry)
  assert.equal((await call(e, 'POST', '/api/requests', entry)).status, 429)
})

test('free times follow the clock, the hours and the closing day', () => {
  assert.deepEqual(shopNow(config, noon), { date: '2026-12-25', minutes: at(13) })
  assert.equal(openDays(config, noon).includes('2026-12-28'), false) // a Monday
  const today = freeTimes(config, [], 'karim', '2026-12-25', 30, noon)
  assert.deepEqual([today[0], today.at(-1)], [at(13, 30), at(19, 30)])
  assert.equal(freeTimes(config, [], 'karim', '2026-12-26', 60, noon).at(-1), at(19))
  const taken = [{ barber: 'karim', date: '2026-12-26', start: at(10), end: at(11) }]
  assert.equal(freeTimes(config, taken, 'karim', '2026-12-26', 30, noon)[0], at(11))
  assert.deepEqual(freeTimes(config, [], 'karim', '2026-12-24', 30, noon), [])
})

test('every language has every text', () => {
  for (const l of ['en', 'ar']) assert.deepEqual(Object.keys(strings[l]), Object.keys(strings.fr))
  for (const item of [...config.barbers, ...config.services]) for (const l of ['fr', 'en', 'ar']) assert.ok(item.name[l], item.id)
})
