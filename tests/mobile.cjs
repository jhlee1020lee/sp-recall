// Two independent browser contexts and an ephemeral synthetic vault.
// In-memory relays by default. SP_FIXTURE_RELAY=yes only exercises fresh synthetic data.
// The test uses neither a personal account nor any saved study content.
const { chromium } = require(process.env.PW_PATH || 'playwright'),
  assert = require('node:assert/strict'),
  crypto = require('node:crypto')
const base = process.argv[2] || 'http://127.0.0.1:18843/'
const live = process.env.SP_FIXTURE_RELAY === 'yes'
const raw = crypto.randomBytes(32),
  secret = raw.toString('base64url')
const suffix = crypto.randomBytes(10).toString('hex')
const alias = live ? '바람시험' + suffix : '가을연습구름'
const roomName = '연습방기록' + suffix
const slot = '00000000-0000-4000-8000-000000000002'
const mockDB = new Map()
const deck = [
  {
    id: 'TEST-1',
    n: 18,
    title: 'Example',
    kind: '교수 기출',
    q: 'Which choice is first?',
    why: 'The first choice.',
    source: '2025-2 Q3(d)',
    pages: '1',
    prior: '',
    note: '',
    opts: ['First', 'Second', 'Third', 'Fourth'],
    ans: 0,
    imgs: [],
    exam: '2025-2',
    points: 1,
    examNo: 1,
  },
]
function sealed(name, data) {
  const iv = crypto.randomBytes(12),
    c = crypto.createCipheriv('aes-256-gcm', raw, iv)
  c.setAAD(Buffer.from(name))
  return Buffer.concat([iv, c.update(data), c.final(), c.getAuthTag()])
}
const files = {
  deck: sealed('deck', JSON.stringify(deck)),
  userid: sealed('userid', secret),
}
let br,
  mode = 'normal',
  errors = [],
  writes = 0
const go = (p, k) =>
  p
    .locator('[data-go="' + k + '"]')
    .first()
    .click()
async function open(phone = false) {
  const p = await br.newPage({
    viewport: phone
      ? { width: 360, height: 780 }
      : { width: 1200, height: 850 },
    isMobile: phone,
    hasTouch: phone,
  })
  p.setDefaultTimeout(35000)
  p.on('pageerror', (e) => errors.push(e.name))
  p.on('websocket', (ws) =>
    ws.on('framesent', ({ payload }) => {
      for (const v of [
        alias,
        secret,
        raw.toString('base64'),
        'TEST-1',
        'First',
        roomName,
        '교수 기출',
      ])
        if (String(payload).includes(v)) errors.push('disclosure')
    }),
  )
  await p.route(/\/(deck|userid)\.bin(\?|$)/, (r) =>
    r.fulfill({
      status: 200,
      body: files[
        r
          .request()
          .url()
          .match(/\/(deck|userid)\.bin/)[1]
      ],
      contentType: 'application/octet-stream',
    }),
  )
  if (!live)
    await p.routeWebSocket(/.*/, (ws) => {
      const url = ws.url()
      if (!mockDB.has(url)) mockDB.set(url, new Map())
      const db = mockDB.get(url),
        idx = [...mockDB.keys()].indexOf(url)
      ws.onMessage((x) => {
        const [op, id, f] = JSON.parse(x)
        const send = (...parts) => ws.send(JSON.stringify(parts))
        if (mode === 'offline' && idx !== 0) {
          ws.close()
          return
        }
        if (op === 'EVENT') {
          const ev = id
          if (ev.tags[0][1] === slot) writes++
          if (!(mode === 'one' && idx !== 0)) {
            db.set(ev.pubkey + '#' + ev.tags[0][1], ev)
          }
          send('OK', ev.id, true, '')
        }
        if (op === 'REQ') {
          for (const ev of db.values())
            if (
              f.authors.includes(ev.pubkey) &&
              (!f['#d'] || f['#d'].includes(ev.tags[0][1]))
            ) {
              send(
                'EVENT',
                id,
                mode === 'tamper' && ev.tags[0][1] === slot
                  ? { ...ev, content: 'broken' }
                  : ev,
              )
            }
          send('EOSE', id)
        }
      })
    })
  return p
}
async function ready(p) {
  await p.waitForSelector('.hero')
}
async function auth(p, val) {
  await p.fill('#idText', val)
  await p.click('form .primary')
}
async function settled(p, tag) {
  try {
    await p.evaluate(async () => {
      window.testStore = await import('./store.js?v=10')
    })
    await p.waitForFunction(
      (t) => {
        const st = window.testStore
        const rows = st.all()
        return (
          st.state.status === '동기화 완료' &&
          rows.map((r) => r.result || r.type).join(',') === t
        )
      },
      tag,
      { timeout: 40000 },
    )
  } catch (e) {
    console.error(
      'state mismatch',
      tag,
      await p.locator('.account').innerText(),
    )
    throw e
  }
}
async function expectError(p, regex) {
  await p.waitForSelector('p.alert:not(:empty)')
  assert.match(await p.locator('p.alert:not(:empty)').last().innerText(), regex)
}
async function shot(p, id) {
  if (process.env.SP_SHOTS === '1' && !live)
    await p.screenshot({ path: id + '.png' })
}
;(async () => {
  br = await chromium.launch({ channel: 'chrome', headless: true })
  const desktop = await open()
  await desktop.goto(base + '#setup=' + secret)
  await desktop.waitForSelector('#nickname')
  assert(!desktop.url().includes(secret))
  await desktop.fill('#nickname', alias)
  await desktop.click('#onlyHere')
  await desktop.waitForSelector('#alias', { state: 'hidden' })
  assert.equal(writes, 0)
  await go(desktop, 'bank')
  await go(desktop, 'one:TEST-1')
  await go(desktop, 'pin:TEST-1')
  await desktop.waitForSelector('.star.on')
  await go(desktop, 'pick:1')
  await go(desktop, 'submit')
  await desktop.waitForSelector('.feedback')
  await settled(desktop, 'pin,오답')
  await go(desktop, 'lock')
  await auth(desktop, alias)
  await ready(desktop)
  await go(desktop, 'alias')
  assert.equal(await desktop.inputValue('#nickname'), alias)
  await shot(desktop, 'register')
  if (!live) {
    mode = 'one'
    await desktop.click('#alias .primary')
    await expectError(desktop, /일부 서버/)
    assert.equal(writes, 3)
    mode = 'normal'
  }
  await desktop.click('#alias .primary')
  await desktop.waitForSelector('#alias', { state: 'hidden' })
  assert.equal(await desktop.locator('.aliasTip').count(), 0)
  await settled(desktop, 'pin,오답')
  if (!live) {
    assert.equal(mockDB.size, 3)
    for (const db of mockDB.values())
      assert([...db.values()].some((ev) => ev.tags[0][1] === slot))
    for (const bad of ['tamper', 'offline']) {
      mode = bad
      const other = await open(true)
      await other.goto(base)
      await auth(other, bad === 'tamper' ? alias : roomName)
      await expectError(other, bad === 'tamper' ? /연결을 확인/ : /서버/)
      assert.equal(await other.locator('[data-go=join-now]').count(), 0)
      await other.close()
    }
    mode = 'normal'
  }
  const phone = await open(true)
  await phone.goto(base)
  assert.equal(await phone.evaluate(() => localStorage.length), 0)
  assert.equal(
    await phone.locator('[data-go=signup], [data-go=join-now]').count(),
    0,
  )
  if (!live) {
    await auth(phone, roomName)
    await expectError(phone, /등록된 개인 아이디가 아니에요/)
    assert.equal(
      await phone
        .locator('[data-go=signup], [data-go=join-now], .hero')
        .count(),
      0,
    )
  }
  await auth(phone, alias.normalize('NFD'))
  await ready(phone)
  await settled(phone, 'pin,오답')
  assert.match(await phone.innerText('.top'), /개인 공부방/)
  assert.equal(await phone.locator('#nickname').count(), 0)
  assert.equal(await phone.locator('.aliasTip').count(), 0)
  await go(phone, 'notes')
  assert.equal(await phone.locator('article').count(), 1)
  await go(phone, 'one:TEST-1')
  assert.equal(await phone.locator('.star.on').count(), 1)
  assert.match(await phone.innerText('.meta'), /교수 기출/)
  await go(phone, 'pick:0')
  await go(phone, 'submit')
  await phone.waitForSelector('.feedback')
  await settled(phone, 'pin,오답,정답')
  await go(desktop, 'account')
  await go(desktop, 'sync')
  await settled(desktop, 'pin,오답,정답')
  await go(desktop, 'close')
  await go(desktop, 'notes')
  await desktop.selectOption('#status', { label: '해결' })
  assert.equal(await desktop.locator('article').count(), 1)
  await go(phone, 'retry:TEST-1')
  await settled(phone, 'pin,오답,정답,retry')
  await go(desktop, 'account')
  await go(desktop, 'sync')
  await settled(desktop, 'pin,오답,정답,retry')
  await go(desktop, 'close')
  await go(desktop, 'home')
  assert.match(await desktop.innerText('.progress'), /현재 정답 1개/)
  await go(desktop, 'selected')
  assert.equal(await desktop.locator('article').count(), 1)
  assert.equal(await desktop.locator('article .star.on').count(), 1)
  await go(desktop, 'one:TEST-1')
  await go(desktop, 'pick:0')
  await go(desktop, 'submit')
  await settled(desktop, 'pin,오답,정답,retry,정답')
  await go(phone, 'account')
  await go(phone, 'sync')
  await settled(phone, 'pin,오답,정답,retry,정답')
  await go(phone, 'close')
  await go(phone, 'notes')
  await go(phone, 'selected')
  assert.equal(await phone.locator('article').count(), 0)
  await phone.selectOption('#status', { label: '보관함' })
  assert.equal(await phone.locator('article').count(), 1)
  console.log(
    'PASS chosen correct answer synced to desktop and cleared on phone by another correct attempt, star intact',
  )
  const marked = 'pin,오답,정답,retry,정답,known'
  await go(phone, 'one:TEST-1')
  await go(phone, 'known-next:TEST-1')
  await settled(phone, marked)
  await go(desktop, 'account')
  await go(desktop, 'sync')
  await settled(desktop, marked)
  await go(desktop, 'close')
  await go(desktop, 'home')
  assert.equal(await desktop.locator('[data-go="exam:round"]').count(), 0)
  await go(desktop, 'known')
  await go(desktop, 'unmark:TEST-1')
  await settled(desktop, marked + ',known')
  await go(phone, 'account')
  await go(phone, 'sync')
  await settled(phone, marked + ',known')
  await go(phone, 'close')
  await go(phone, 'home')
  assert.equal(await phone.locator('[data-go="exam:round"]').count(), 1)
  console.log('PASS mark as correct on phone, exclude on PC, undo on PC, reinclude on phone')
  await go(phone, 'home')
  await go(phone, 'account')
  await shot(phone, 'phone-linked')
  await go(phone, 'alias')
  await shot(phone, 'phone-dialog')
  assert.equal(await phone.inputValue('#nickname'), alias)
  if (!live) {
    const other = await open()
    await other.goto(base)
    const before = writes
    await auth(other, roomName)
    await expectError(other, /등록된 개인 아이디가 아니에요/)
    assert.equal(writes, before)
    await other.close()
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS ' +
      (live ? 'live relays' : 'mock relays') +
      ' / isolated vault, existing Korean ID activation, sign-up removed, fresh phone login by ID, original mode, bookmark and wrong-answer sync, correction synced back to desktop, no plaintext in frames',
  )
  if (!live)
    console.log(
      'PASS local-only, partial readback and retry, tampered replies, outage, unknown IDs cannot create rooms',
    )
})()
  .catch((e) => {
    console.error(
      String(e)
        .replaceAll(secret, '[secret]')
        .replaceAll(alias, '[name]')
        .replaceAll(suffix, '[test]')
        .slice(0, 360),
    )
    console.error(
      e.stack
        ?.split('\n')
        .filter((l) => l.includes('mobile.cjs:'))
        .slice(0, 4)
        .join('\n'),
    )
    process.exitCode = 1
  })
  .finally(() => br?.close())
