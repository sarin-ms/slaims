import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { text } from 'node:stream/consumers'
import test from 'node:test'
import { promisify } from 'node:util'

const hosted = process.env.HOSTED === '1'
const origin = new URL(process.env.BASE_URL ?? `http://127.0.0.1:${hosted ? 4173 : 5173}`).origin
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(origin).hostname), 'Local tests only')
const demo = '/api/demo/session'
const profile = '/api/session'
const inventory = lab => `/api/labs/${lab}/inventory`
const label = (lab, id) => `/api/labs/${lab}/labels/${id}`
const assetDetail = (lab, id) => `/api/labs/${lab}/assets/${id}`
const browse = '/api/inventory'
const lookup = '/api/lookup'
const json = { origin, 'content-type': 'application/json' }
const post = persona => ({ method: 'POST', headers: json, body: JSON.stringify({ persona }) })
const find = (cookie, kind, value, labId) => ({
  cookie, method: 'POST', headers: json, body: JSON.stringify({ kind, value, labId }),
})
const logout = { method: 'DELETE', headers: { origin } }

async function api(path, status, { cookie, headers, ...init } = {}) {
  const response = await fetch(origin + path, {
    ...init, redirect: 'error', headers: { ...(cookie && { cookie }), ...headers },
  })
  const context = `${init.method ?? 'GET'} ${path}`
  assert.equal(response.status, status, `${context} returned ${response.status}, expected ${status}`)
  if (status === 204) return
  assert.match(response.headers.get('content-type') ?? '', /^application\/json/i, context)
  const data = await response.json()
  if (status >= 400) {
    assert.deepEqual(Object.keys(data), ['error'], context)
    assert.match(data.error, /\S/, context)
  }
  return { data, headers: response.headers }
}

test('health identifies the build and unknown API routes never serve SPA HTML', async () => {
  const { data } = await api('/api/health', 200)
  assert.deepEqual(data, { ok: true, demo: !hosted })
  await api('/api/no-such-route', 404, { headers: { accept: 'text/html' } })
})

test('browser navigation serves the SPA shell for deep links and keeps API routes separate', async () => {
  // Node fetch forces Sec-Fetch-Mode to "cors". Use the HTTP client to model a navigation.
  const client = origin.startsWith('https:') ? https : http
  const headers = { accept: 'text/html', 'sec-fetch-mode': 'navigate' }
  for (const path of ['/inventory', '/labs', '/inventory/electronics/a-001', '/lookup', '/stock']) {
    const [response] = await once(client.get(origin + path, { headers }), 'response')
    assert.equal(response.statusCode, 200, path)
    assert.match(response.headers['content-type'] ?? '', /^text\/html/i, path)
    assert.match(await text(response), /id=["']root["']/, path)
  }
  const [missing] = await once(client.get(origin + '/api/no-such-route', { headers }), 'response')
  assert.equal(missing.statusCode, 404)
  assert.match(missing.headers['content-type'] ?? '', /^application\/json/i)
  missing.resume()
})

test('anonymous clients cannot supply an identity or retrieve protected records', async () => {
  await api(profile, 401)
  const headers = { 'x-role': 'storekeeper', 'x-user-id': 'storekeeper', 'x-lab-id': 'electronics' }
  await api(inventory('electronics'), 401, { headers })
  await api(label('electronics', 'a-001'), 401, { headers })
  await api(browse + '?q=EL-0248', 401, { headers })
  await api(assetDetail('electronics', 'a-001'), 401, { headers })
  await api('/api/labs/electronics/stock', 401, { headers })
  await api('/api/labs/electronics/stock', 401, { method: 'POST', headers: json })
  await api(lookup, 401, find(undefined, 'tag', 'EL-0248'))
  await api(lookup, 401, find(undefined, 'qr', '0'.repeat(32)))
  await api(profile, 401, { cookie: `slaims_demo=${'a'.repeat(64)}` })
})

test('static file handling never serves the local seed', async () => {
  const response = await fetch(origin + '/seed.sql')
  assert.doesNotMatch(await response.text(), /INSERT INTO|EL-0248|CS-0127/)
})

if (hosted) {
  test('hosted build has no demo session routes or default identity', async () => {
    const { headers } = await api(demo, 404, post('stores'))
    assert.equal(headers.has('set-cookie'), false)
    await api(demo, 404, logout)
    await api(profile, 401)
  })
} else {
  test('demo sign-in checks origin, content type and strict JSON input', async () => {
    const valid = post('faculty')
    await api(demo, 403, { ...valid, headers: { 'content-type': 'application/json' } })
    await api(demo, 403, { ...valid, headers: { ...json, origin: 'https://other.invalid' } })
    await api(demo, 415, { ...valid, headers: { origin, 'content-type': 'text/plain' } })
    await api(demo, 422, post('administrator'))
    await api(demo, 422, { ...valid, body: '{' })
    await api(demo, 422, { ...valid, body: JSON.stringify({ persona: 'faculty', role: 'storekeeper', labId: 'computer' }) })
  })

  test('Faculty can read Electronics only, with expired and revoked grants excluded', async t => {
    const cookie = await login('faculty', 'faculty', ['electronics'])
    t.after(() => api(demo, 204, { ...logout, cookie }))
    await checkInventory(cookie, 'electronics', 'EL-0164')
    const headers = { 'x-role': 'storekeeper', 'x-user-id': 'storekeeper', 'x-lab-id': 'computer' }
    await api(inventory('computer'), 403, { cookie, headers })
    await api(label('computer', 'a-006'), 403, { cookie, headers })
    await api(label('electronics', 'a-001'), 403, { cookie, headers })
    await api(inventory('electronics') + '?role=storekeeper&labId=computer', 422, { cookie })
    await api(inventory('INVALID!'), 422, { cookie })
  })

  test('Computer Lab in-charge cannot switch labs or preview labels', async t => {
    const cookie = await login('labLead', 'lab_in_charge', ['computer'])
    t.after(() => api(demo, 204, { ...logout, cookie }))
    await checkInventory(cookie, 'computer', 'CS-0127')
    await api(inventory('electronics'), 403, { cookie })
    await api(label('computer', 'a-006'), 403, { cookie })
  })

  test('Stores can preview labels only for assets belonging to the requested lab', async t => {
    const cookie = await login('stores', 'storekeeper', ['computer', 'electronics'])
    t.after(() => api(demo, 204, { ...logout, cookie }))
    const pending = await scopePending(cookie)
    for (const [labId, tag] of [['electronics', 'EL-0248'], ['computer', 'CS-0127']]) {
      if (labId === 'electronics' && pending) {
        await api(label(labId, 'a-001'), 404, { cookie })
        continue
      }
      const { id, name, model } = await checkInventory(cookie, labId, tag)
      const { data } = await api(label(labId, id), 200, { cookie })
      assert.equal(data.labId, labId)
      assert.deepEqual(data.asset, { id, tag, name, model })
      assert.match(data.qr.locator, /^[0-9a-f]{32}$/)
      assert.match(data.qr.modules, /^[01]+(?:\n[01]+)+$/)
    }
    await api(label('electronics', 'a-006'), 404, { cookie })
    await api(label('computer', 'a-001'), 404, { cookie })
    await api(label('computer', 'INVALID!'), 422, { cookie })
  })

  test('inventory search is scoped, literal and paged with deterministic ties', async t => {
    const stores = await login('stores', 'storekeeper', ['computer', 'electronics'])
    const faculty = await login('faculty', 'faculty', ['electronics'])
    t.after(async () => {
      await api(demo, 204, { ...logout, cookie: stores })
      await api(demo, 204, { ...logout, cookie: faculty })
    })
    const first = (await api(browse + '?sort=name', 200, { cookie: stores })).data
    const next = (await api(browse + '?sort=name&page=2', 200, { cookie: stores })).data
    const again = (await api(browse + '?sort=name', 200, { cookie: stores })).data
    assert.deepEqual(again, first)
    const pending = await scopePending(stores)
    assert.ok(first.total >= (pending ? 8 : 9))
    assert.equal(first.assets.length, first.pageSize)
    assert.equal(new Set([...first.assets, ...next.assets].map(a => a.id)).size, first.total)
    assert.equal(first.counts.all, first.total)

    const assetSearch = async (q, options = '') =>
      (await api(browse + '?q=' + encodeURIComponent(q) + options, 200, { cookie: faculty })).data
    for (const q of ['oscilloscope', 'a-001', 'el-0248', 'sn-26-0248']) {
      assert.deepEqual((await assetSearch(q)).assets.map(a => a.tag), pending ? [] : ['EL-0248'])
    }
    for (const q of ['multimeter', 'a-002', 'el-0164', 'sn-26-0164']) {
      assert.deepEqual((await assetSearch(q)).assets.map(a => a.tag), ['EL-0164'])
    }
    assert.deepEqual((await assetSearch('', '&condition=faulty')).assets.map(a => a.tag), ['EL-0021'])
    for (const query of ['CS-0127', 'SN-26-0127', '%', 'no-such-asset']) {
      assert.equal((await assetSearch(query)).total, 0)
    }
    await api(browse + '?lab=computer&q=CS-0127', 403, { cookie: faculty })
    await api(browse + '?lab=electronics&lab=computer', 422, { cookie: faculty })
    await api(browse + '?page=0', 422, { cookie: faculty })
    await api(browse + '?role=storekeeper', 422, { cookie: faculty })
    await api(browse + '?q=' + 'x'.repeat(81), 422, { cookie: faculty })
    const lots = (await api(browse + '?type=lots&q=fuse', 200, { cookie: faculty })).data
    assert.equal(lots.total, 1)
    assert.deepEqual(lots.assets, [])
    assert.equal(lots.lots[0].unit, 'pieces')
    assert.ok(Number.isInteger(lots.lots[0].quantity))
    const register = (await api('/api/labs/electronics/stock', 200, { cookie: faculty })).data
    const fuses = register.positions.find(item => item.id === lots.lots[0].code)
    assert.equal(fuses.balance, lots.lots[0].quantity)
    assert.equal(fuses.reconciled, true)
    assert.equal(fuses.history.some(row => 'evidence' in row), false)
    await api('/api/labs/computer/stock', 403, { cookie: faculty })
    await api('/api/labs/electronics/stock', 403, { cookie: faculty, method: 'POST', headers: json })
    assert.equal((await api(browse + '?type=lots&q=rj45', 200, { cookie: faculty })).data.total, 0)
  })

  test('direct records, normalized tags and opaque QR locators share scoped history', async t => {
    const stores = await login('stores', 'storekeeper', ['computer', 'electronics'])
    const cases = [
      { persona: 'faculty', role: 'faculty', lab: 'electronics', id: 'a-001', tag: 'EL-0248', date: '2026-02-18', ref: 'SR-26 / 048' },
      { persona: 'labLead', role: 'lab_in_charge', lab: 'computer', id: 'a-006', tag: 'CS-0127', date: '2026-12-17', ref: 'TR-032' },
    ]
    const cookies = [stores]
    const pending = await scopePending(stores)
    t.after(async () => {
      for (const cookie of cookies) await api(demo, 204, { ...logout, cookie })
    })
    for (const entry of cases) {
      if (pending && entry.id === 'a-001') {
        entry.locator = 'e048c93cd8cc056b5d5fe2c6e4307313'
        continue
      }
      entry.locator = (await api(label(entry.lab, entry.id), 200, { cookie: stores })).data.qr.locator
    }
    for (const entry of cases) {
      const { id, tag, lab, locator, ref, date } = entry
      const other = cases.find(sample => sample !== entry)
      const cookie = await login(entry.persona, entry.role, [lab])
      cookies.push(cookie)
      if (pending && id === 'a-001') {
        await api(assetDetail(lab, id), 404, { cookie })
        await api(lookup, 404, find(cookie, 'tag', tag))
        await api(lookup, 404, find(cookie, 'qr', locator))
        await api(assetDetail(other.lab, other.id), 403, { cookie })
        await api(lookup, 404, find(cookie, 'tag', other.tag))
        continue
      }
      const { data: details } = await api(assetDetail(lab, id), 200, { cookie })
      assert.equal(details.asset.tag, tag)
      assert.equal(details.asset.purchasedOn, null)
      assert.deepEqual(details.history.map(e => [e.occurredOn, e.registerReference]), [[date, ref]])
      assert.equal('archiveReference' in details.history[0], false)
      assert.equal('qr' in details.asset, false)
      assert.deepEqual((await api(lookup, 200, find(cookie, 'tag', ` ${tag.toLowerCase()} `))).data, details)
      assert.deepEqual((await api(lookup, 200, find(cookie, 'qr', locator))).data, details)
      const unknown = (await api(lookup, 404, find(cookie, 'tag', 'UNKNOWN-01'))).data
      assert.deepEqual((await api(lookup, 404, find(cookie, 'tag', other.tag))).data, unknown)
      assert.deepEqual((await api(lookup, 404, find(cookie, 'qr', other.locator))).data, unknown)
      assert.deepEqual((await api(lookup, 404, find(cookie, 'qr', '0'.repeat(32)))).data, unknown)
      await api(lookup, 404, find(stores, 'tag', other.tag, lab))
      await api(lookup, 403, find(cookie, 'qr', other.locator, other.lab))
      await api(lookup, 422, find(cookie, 'tag', '<invalid>'))
      await api(lookup, 422, find(cookie, 'qr', tag))
      await api(assetDetail(other.lab, other.id), 403, { cookie })
      await api(assetDetail(lab, other.id), 404, { cookie })
      await api(label(lab, id), 403, { cookie })
    }
    if (!pending) {
      const { data: el } = await api(assetDetail('electronics', 'a-001'), 200, { cookie: stores })
      assert.equal(el.history[0].archiveReference, 'LAB/26/0048')
    }
    const { data: unknown } = await api(assetDetail('computer', 'a-009'), 200, { cookie: stores })
    assert.equal(unknown.asset.serialNumber, null)
    assert.equal(unknown.asset.purchasedOn, null)
    assert.deepEqual(unknown.history, [])
  })

  test('dry-run import preserves unknowns and reports case-insensitive duplicate rows', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'slaims-import-'))
    const file = join(dir, 'preview.json')
    const first = {
      id: 'preview-1', labId: 'electronics', locationId: 'bay-04', tag: 'EL-9001',
      name: 'Synthetic oscilloscope', model: 'Demo model', kind: 'scope', condition: 'working',
      purchasedOn: null,
    }
    const second = { ...first, id: 'preview-2', labId: 'computer', locationId: 'desk-12', tag: 'CS-9002' }
    const preview = async rows => {
      writeFileSync(file, JSON.stringify(rows))
      return promisify(execFile)(process.execPath, ['scripts/database.mjs', 'import-preview', file], {
        encoding: 'utf8', timeout: 45_000,
      })
    }
    try {
      const valid = await preview([first, second])
      assert.match(valid.stdout, /2 asset rows passed.*No rows were written/)
      await assert.rejects(preview([
        first,
        { ...second, tag: ' el-9001 ' },
        { ...second, id: 'preview-3', tag: 'el-0248', locationId: 'bay-04' },
      ]), invalid => {
        assert.equal(invalid.code, 1, invalid.stderr)
        assert.match(invalid.stderr, /Row 2.*Duplicate tag also appears in row 1/)
        assert.match(invalid.stderr, /Row 3.*tag is already registered/)
        assert.match(invalid.stderr, /Row 3.*Location does not belong/)
        return true
      })
    } finally {
      rmSync(file, { force: true })
      rmdirSync(dir)
    }
  })

  test('switching personas and signing out invalidate old sessions server-side', async () => {
    const stores = await login('stores', 'storekeeper', ['computer', 'electronics'])
    const cookie = await login('faculty', 'faculty', ['electronics'], stores)
    assert.notEqual(stores, cookie)
    await api(profile, 401, { cookie: stores })
    await api(inventory('computer'), 403, { cookie })
    await api(demo, 403, { method: 'DELETE', headers: { origin: 'https://other.invalid' }, cookie })
    await api(profile, 200, { cookie })
    await api(demo, 204, { ...logout, cookie })
    await api(profile, 401, { cookie })
    await api(inventory('electronics'), 401, { cookie })
  })
}

async function login(persona, role, labs, previous) {
  const { data, headers } = await api(demo, 200, { ...post(persona), cookie: previous })
  const issued = headers.get('set-cookie')
  assert.match(issued, /^slaims_demo=[^;]+;/)
  assert.match(issued, /HttpOnly/i)
  assert.match(issued, /SameSite=Strict/i)
  assert.match(issued, /Path=\/api(?:;|$)/i)
  const cookie = issued.split(';')[0]
  assert.equal(data.persona, persona)
  for (const record of [data.user, data.college]) {
    assert.match(record.id, /\S/)
    assert.match(record.name, /\S/)
  }
  assert.deepEqual(data.labs.map(lab => lab.id).sort(), labs)
  for (const lab of data.labs) {
    assert.match(lab.name, /\S/)
    assert.match(lab.department, /\S/)
    assert.equal(lab.role, role)
    assert.equal(lab.canPreviewLabels, persona === 'stores')
    assert.equal(lab.canPostStock, persona === 'stores')
  }
  assert.deepEqual((await api(profile, 200, { cookie })).data, data)
  return cookie
}

// Smoke tests are read-only against stock. Exercise both sides of acceptance in test:stock.
async function scopePending(stores) {
  const { data } = await api('/api/labs/electronics/stock', 200, { cookie: stores })
  const scope = data.positions.find(p => p.id === 'a-001')
  assert.equal(scope.code, 'EL-0248')
  assert.equal(scope.reconciled, true)
  if (scope.kind === 'incoming') {
    assert.equal(scope.balance, 0)
    assert.equal(scope.delivery.invoice, 'INV-2026-041')
    assert.deepEqual(scope.history, [])
    return true
  }
  assert.equal(scope.kind, 'asset')
  assert.equal(scope.balance, 1)
  return false
}

async function checkInventory(cookie, labId, tag) {
  const { data } = await api(inventory(labId), 200, { cookie })
  assert.equal(data.labId, labId)
  for (const asset of data.assets) {
    assert.deepEqual(Object.keys(asset).sort(), ['condition', 'id', 'kind', 'location', 'model', 'name', 'tag'])
    for (const value of Object.values(asset)) assert.match(value, /\S/)
    assert.ok(asset.tag.startsWith(tag.slice(0, 3)), `${asset.tag} leaked into ${labId}`)
  }
  const sample = data.assets.find(asset => asset.tag === tag)
  assert.ok(sample, `Missing ${tag} in ${labId}`)
  return sample
}
