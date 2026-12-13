const { chromium } = require(process.env.PW_PATH || 'playwright'),
  fs = require('node:fs'),
  assert = require('node:assert/strict')
let br
const base = process.argv[2] || 'http://127.0.0.1:18843/',
  go = (p, a) =>
    p
      .locator('[data-go="' + a + '"]')
      .first()
      .click()
const errors = []
async function ready(p) {
  await p.waitForSelector('.hero')
  await p.waitForFunction(() =>
    document.querySelector('.account')?.innerText.includes('동기화 완료'),
  )
}
async function signup(p, s) {
  await go(p, 'signup')
  await p.fill('#idText', s)
  await p.check('form input[type=checkbox]')
  await p.click('form .primary')
  await ready(p)
}
async function measure(p, title) {
  const width = await p.evaluate(
    () => document.documentElement.scrollWidth - innerWidth,
  )
  if (width > 1) errors.push([title, width])
}
;(async () => {
  br = await chromium.launch({ channel: 'chrome', headless: true })
  const p = await br.newPage({
    viewport: { width: 320, height: 720 },
    isMobile: true,
  })
  p.setDefaultTimeout(25000)
  p.on('pageerror', (e) => errors.push(e.name))
  const events = new Map()
  await p.routeWebSocket(/.*/, (ws) =>
    ws.onMessage((x) => {
      const [op, id, f] = JSON.parse(x)
      if (op === 'REQ') {
        for (const ev of events.values())
          if (
            f.authors.includes(ev.pubkey) &&
            (!f['#d'] || f['#d'].includes(ev.tags[0][1]))
          )
            ws.send(JSON.stringify(['EVENT', id, ev]))
        ws.send(JSON.stringify(['EOSE', id]))
      }
      if (op === 'EVENT') {
        events.set(id.id, id)
        ws.send(JSON.stringify(['OK', id.id, true, '']))
      }
    }),
  )
  await p.goto(base)
  await p.waitForSelector('#idText')
  await measure(p, 'login')
  await signup(p, '테스트하나')
  await measure(p, 'home')
  for (const [part, count] of [
    ['2025-2', 21],
    ['2025-1', 15],
    ['2024-2', 12],
    ['13~17강', 172],
    ['18~21강', 123],
    ['보강 문제', 48],
  ]) {
    await go(p, 'part:' + part)
    assert.equal(await p.locator('article').count(), count)
    await measure(p, 'filter-' + part)
    await go(p, 'home')
  }
  await go(p, 'target')
  assert.ok((await p.innerText('.path')).includes('1 / 48'))
  await go(p, 'bank')
  await measure(p, 'bank')
  assert.equal(await p.locator('article').count(), 295)
  await go(p, 'pin:P24F-01')
  await p.waitForSelector('.star.on')
  await go(p, 'all')
  let ncode = 0,
    ntable = 0
  for (let i = 0; i < 295; i++) {
    const item = await p.evaluate(() => ({
      meta: document
        .querySelector('.meta')
        .textContent.trim()
        .split('　')
        .pop(),
      text: document.querySelector('.reading').innerText,
      code: !!document.querySelector('pre'),
      table: !!document.querySelector('table'),
    }))
    assert.ok(
      item.text && !item.text.includes('@@') && !item.text.includes('##'),
    )
    if (item.code) ncode++
    if (item.table) ntable++
    await measure(p, item.meta)
    if (await p.locator('[data-go=reveal]').count()) await go(p, 'reveal')
    else {
      await go(p, 'submit')
      await go(p, 'grade:부분')
    }
    await p.waitForSelector('[data-go=next]')
    assert.ok((await p.innerText('.feedback')).length > 15)
    await measure(p, item.meta + '-feedback')
    await go(p, 'next')
  }
  await p.waitForSelector('.rows')
  await measure(p, 'end')
  await go(p, 'home')
  await go(p, 'account')
  await measure(p, 'account')
  const download = p.waitForEvent('download')
  await go(p, 'backup')
  const backup = await (await download).path()
  await go(p, 'close')
  const pdf = p.waitForEvent('download')
  await go(p, 'sources')
  assert.equal(
    fs
      .readFileSync(await (await pdf).path())
      .subarray(0, 4)
      .toString(),
    '%PDF',
  )
  await go(p, 'lock')
  await p.waitForSelector('#idText')
  await signup(p, '테스트둘')
  await go(p, 'notes')
  assert.equal(await p.locator('article').count(), 0)
  await go(p, 'account')
  await p.setInputFiles('#file', backup)
  await p.getByText('이 공부방의 백업인지 확인하세요.').waitFor()
  await go(p, 'close')
  await go(p, 'lock')
  await p.waitForSelector('#idText')
  await p.fill('#idText', '테스트하나')
  await p.click('form .primary')
  await p.waitForSelector('.hero')
  assert.equal(await p.innerText('.hero em'), '295')
  await go(p, 'account')
  await p.setInputFiles('#file', backup)
  await p.getByText('기록을 복원했어요.').waitFor()
  assert.equal(await p.locator('article').count(), 295)
  console.log(
    'Practice 295 prompts + feedback, code',
    ncode,
    'tables',
    ntable,
    'pdf, backup, isolated second signup, issues',
    errors.length,
    errors.slice(0, 6),
  )
  assert.equal(errors.length, 0)
})()
  .catch((e) => {
    console.error(String(e).slice(0, 350))
    process.exitCode = 1
  })
  .finally(() => br?.close())
