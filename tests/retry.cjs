const { chromium } = require(process.env.PW_PATH || 'playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')

const base = new URL(process.argv[2] || 'http://127.0.0.1:18843/')

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    const p = await browser.newPage({
      viewport: { width: 320, height: 760 },
      isMobile: true,
      acceptDownloads: true,
    })
    p.setDefaultTimeout(25000)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.name))
    const go = (action) =>
      p
        .locator('[data-go="' + action + '"]')
        .first()
        .click()
    await p.route('**/*', (r) =>
      new URL(r.request().url()).origin === base.origin
        ? r.continue()
        : r.abort(),
    )
    const events = new Map()
    await p.routeWebSocket(/.*/, (ws) =>
      ws.onMessage((x) => {
        const [op, id, filter] = JSON.parse(x)
        if (op === 'REQ') {
          for (const e of events.values()) {
            if (
              filter.authors.includes(e.pubkey) &&
              (!filter['#d'] || filter['#d'].includes(e.tags[0][1]))
            )
              ws.send(JSON.stringify(['EVENT', id, e]))
          }
          ws.send(JSON.stringify(['EOSE', id]))
        }
        if (op === 'EVENT') {
          events.set(id.id, id)
          ws.send(JSON.stringify(['OK', id.id, true, '']))
        }
      }),
    )
    const select = await require('./fixture.cjs').installRoom(p)
    await p.goto(base.href)
    await p.fill('#idText', select().toString('base64url'))
    await p.click('form .primary')
    await p.waitForSelector('.hero')
    assert.match(await p.innerText('main'), /개인 공부방/)

    const q = 'A-HTTP-HOL'
    const assertWidth = async () =>
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      )
    async function shot(name) {
      await assertWidth()
      if (process.env.SP_RETRY_SHOTS)
        await p.screenshot({
          path: process.env.SP_RETRY_SHOTS + '/' + name + '.png',
        })
    }
    await go('bank')
    await go('one:' + q)
    await p.locator('.known-next').scrollIntoViewIfNeeded()
    await shot('mark')
    await go('known-next:' + q)
    await p.waitForSelector('#toast .unmark')
    assert.match(await p.innerText('main'), /정답 1.*정답 처리 1개 포함/)
    await p.locator('#toast .unmark').click()
    await go('home')
    const fullSize = () => p.locator('[data-go="exam:full"]').innerText().then(s => +s.match(/\d+/)[0])
    const size = await fullSize()
    await go('exam:full')
    const first = (await p.locator('.known-next').getAttribute('data-go')).split(':')[1]
    await go('known-next:' + first)
    await p.waitForSelector('.path b')
    assert.match(await p.innerText('.path b'), /^2 \/ /)
    const next = await p.locator('.known-next').getAttribute('data-go')
    assert.notEqual(next, 'known-next:' + first)
    await p.reload()
    await p.waitForSelector('.hero')
    assert.match(await p.innerText('.progress'), /제출 0개.*현재 정답 1개/)
    assert.equal(await fullSize(), size - 1)
    await go('resume')
    assert.equal(await p.locator('.known-next').getAttribute('data-go'), next)
    await go('home')
    await go('known')
    assert.equal(await p.locator('article').count(), 1)
    await shot('manage')
    const before = p.waitForEvent('download')
    await go('home')
    await go('studylog')
    const log = await fs.readFile(await (await before).path(), 'utf8')
    assert.ok(log.includes('직접 풀이 없이 정답 처리한 항목 (복습 제외)　' + first))
    await go('known')
    await go('unmark:' + first)
    await go('home')
    assert.equal(await fullSize(), size)
    console.log('PASS mark correct, undo, auto-advance, reload, resume, exclude and export separately')
    await go('bank')
    await go('one:' + q)
    await p.fill('#answer', 'Example answer')
    await go('submit')
    await go('grade:정답')
    await p.waitForSelector('.feedback .retry')
    assert.equal(await p.innerText('.feedback h3'), '정답')
    await go('retry:' + q)
    await p.waitForSelector('.feedback .retry[aria-pressed=true]')
    assert.match(await p.innerText('.retry-notice'), /오답노트/)
    await p.locator('.feedback .buttons').scrollIntoViewIfNeeded()
    await shot('selected')
    await go('next')
    assert.equal(await p.locator('[data-go=again]').count(), 0)
    await go('retry:' + q)
    await p.waitForSelector('.rows .retry[aria-pressed=false]')
    await go('history:' + q)
    await p.locator('dialog .retry').click()
    await p.waitForSelector('dialog .retry[aria-pressed=true]')
    await go('close')
    await p.reload()
    await p.waitForSelector('.hero')
    assert.match(await p.innerText('.progress'), /제출 1개.*현재 정답 1개/)
    assert.equal(await p.innerText('.review-line em'), '1')
    await go('notes')
    assert.equal(await p.locator('article').count(), 1)
    assert.equal(await p.innerText('article .badge'), '정답')
    await go('selected')
    await shot('notes')
    assert.equal(await p.inputValue('#status'), '다시 풀어보기')
    const dl = p.waitForEvent('download')
    await go('studylog')
    const md = await fs.readFile(await (await dl).path(), 'utf8')
    assert.match(md, /직접 고른 다시 풀기　A-HTTP-HOL/)
    assert.match(md, /직접 풀이 1회 \(정답 1, 부분 정답 0, 오답 0\)/)
    for (const status of ['미해결', '오답', '보관함']) {
      await p.selectOption('#status', { label: status })
      assert.equal(await p.locator('article').count(), 0)
    }
    await go('selected')
    await go('all')
    await go('reveal')
    await go('notes')
    await go('selected')
    assert.equal(await p.locator('article').count(), 1)
    await go('one:' + q)
    await p.fill('#answer', 'Try again')
    await go('submit')
    await go('grade:오답')
    await go('notes')
    await go('selected')
    assert.equal(await p.locator('article').count(), 1)
    await go('retry:' + q)
    await p.waitForSelector('.empty')
    await go('pending')
    assert.equal(await p.innerText('article .badge'), '오답')
    await go('one:' + q)
    await go('known-next:' + q)
    await go('notes')
    assert.equal(await p.locator('article').count(), 0)
    await p.selectOption('#status', { label: '정답 처리' })
    await p.locator('article .unmark').click()
    await go('pending')
    assert.equal(await p.innerText('article .badge'), '오답')
    await go('one:' + q)
    await p.fill('#answer', 'Correct')
    await go('submit')
    await go('grade:정답')
    await go('retry:' + q)
    await go('notes')
    await go('selected')
    await go('all')
    await p.fill('#answer', 'Correct again')
    await go('submit')
    await go('grade:정답')
    await go('notes')
    assert.equal(await p.locator('article').count(), 0)
    await p.selectOption('#status', { label: '해결' })
    assert.equal(await p.locator('article').count(), 1)
    assert.deepEqual(errors, [])
    console.log(
      'PASS graded, summary and history selection, reload, grade, filter, export, reveal, wrong, cancel, automatic removal on correct retry',
    )
  } finally {
    await browser.close()
  }
}

run().catch((e) => {
  console.error(String(e).slice(0, 400))
  process.exitCode = 1
})
