// Synthetic private room. Never fetch the real vault or connect to a relay.
const { chromium } = require(process.env.PW_PATH || 'playwright')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs/promises')

const base = new URL(process.argv[2] || 'http://127.0.0.1:18874/')
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname))
assert.equal(base.protocol, 'http:')
const raw = crypto.randomBytes(32)
const secret = raw.toString('base64url')
const question = {
  id: 'A-HTTP-HOL',
  n: 18,
  title: 'HTTP',
  kind: '외부 변형',
  q: 'Why reuse a TCP connection for more than one HTTP request?',
  why: '(a) 연결을 재사용한다. (b) 새 연결 설정을 생략한다.',
  source: 'Fixture',
}
const answer = 'The next request skips a new TCP handshake.'
const sol = {
  score: 60,
  good: '연결 재사용을 설명했어요.',
  missing: '어떤 절차를 생략하는지 확인하세요.',
  explanation: '첫 채점에서는 절차 설명에 부분 점수를 줬어요.',
  example: '(a) A = "one", "two words", NULL; B = "x; Y = z"; C = v. There are two entries. (b) D = "x=y", NULL; E = "/bin/example"; F = env. Preserve <tag> and `f(a); B = 3`.',
  model: 'gpt-6.2-sol',
}
const astra = {
  score: 100,
  good: '연결 설정을 생략한다고 답했어요.',
  missing: '',
  explanation: '답안의 handshake가 연결 설정을 가리켜요.',
  example: 'Reuse avoids another handshake.',
  model: 'gpt-6.3-astra',
}

function seal(name, data) {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', raw, iv)
  cipher.setAAD(Buffer.from(name))
  return Buffer.concat([
    iv,
    cipher.update(data),
    cipher.final(),
    cipher.getAuthTag(),
  ])
}

async function mockRoom(page, requests, score) {
  const { channel } = await import('../docs/grader.js')
  const ch = await channel(raw)
  const files = new Map([
    ['deck.bin', seal('deck', JSON.stringify([question]))],
    ['userid.bin', seal('userid', secret)],
  ])
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== base.origin) return route.abort()
    const name = url.pathname.split('/').at(-1)
    if (files.has(name))
      return route.fulfill({
        body: files.get(name),
        contentType: 'application/octet-stream',
      })
    if (name.endsWith('.bin')) return route.abort()
    return route.continue()
  })

  const relays = new Map()
  const seen = new Set()
  await page.routeWebSocket(/.*/, (ws) => {
    if (!relays.has(ws.url())) relays.set(ws.url(), new Map())
    const records = relays.get(ws.url())
    const send = (...parts) => ws.send(JSON.stringify(parts))
    let sub
    ws.onMessage(async (frame) => {
      const [op, event, filter] = JSON.parse(frame)
      if (op === 'REQ') {
        sub = event
        for (const row of records.values())
          if (
            filter.authors.includes(row.pubkey) &&
            (!filter['#d'] || filter['#d'].includes(row.tags[0][1]))
          )
            send('EVENT', sub, row)
        send('EOSE', sub)
      } else if (op === 'EVENT' && event.kind === 30078) {
        records.set(event.tags[0][1], event)
        send('OK', event.id, true, '')
      } else if (op === 'EVENT' && event.kind === 21078) {
        // Multiple relays may forward the same signed request.
        if (seen.has(event.id)) return
        seen.add(event.id)
        const { id, body } = await ch.read(0, event)
        requests.push(body)
        const grade = body.review === true ? { ...astra, score } : sol
        send('EVENT', sub, await ch.seal(1, id, { status: 'started' }))
        send('EVENT', sub, await ch.seal(1, id, { status: 'ok', grade }))
      }
    })
  })
}

function checkReports(text) {
  assert.match(text, /GPT-6\.2 Sol/i)
  assert.match(text, /GPT-6\.3 Astra/i)
  for (const part of [answer, sol.explanation, astra.explanation])
    assert.ok(text.includes(part), 'Missing ' + part)
}

async function checkLayout(panel) {
  const example = panel.locator('.grade-report div p').last()
  assert.equal(await example.innerText(), [
    '(a) A = "one", "two words", NULL;',
    'B = "x; Y = z";',
    'C = v.',
    'There are two entries.',
    '',
    '(b) D = "x=y", NULL;',
    'E = "/bin/example";',
    'F = env.',
    'Preserve <tag> and `f(a); B = 3`.',
  ].join('\n'))
  const box = await example.boundingBox()
  assert.ok(box.height > 200 && box.width <= panel.page().viewportSize().width)
}

async function checkReview(browser, score, fromHistory = false) {
  const page = await browser.newPage({
    serviceWorkers: 'block',
    viewport: fromHistory ? { width: 360, height: 800 } : { width: 1280, height: 900 },
    acceptDownloads: true,
  })
  try {
    page.setDefaultTimeout(10000)
    const errors = []
    const requests = []
    page.on('pageerror', (e) => errors.push(e.message))
    await mockRoom(page, requests, score)
    const go = (action) =>
      page
        .locator('[data-go="' + action + '"]')
        .first()
        .click()
    await page.goto(base.href)
    await page.fill('#idText', secret)
    await page.click('form .primary')
    await page.waitForSelector('.hero')
    await go('bank')
    await go('one:' + question.id)
    await page.fill('#answer', answer)
    await go('ai')

    const recheck = '[data-go^="recheck:"]'
    const feedback = page.locator('#feedback')
    const history = page.locator('dialog .record')
    assert.equal(await feedback.locator('h3').innerText(), '부분 정답')
    assert.match(await feedback.innerText(), /60\s*\/\s*100/)
    await checkLayout(feedback)
    assert.equal(await feedback.locator('.explanation').innerText(), question.why.replace(' (b)', '\n\n(b)'))
    if (process.env.PROOF) await feedback.locator('.grade-report').screenshot({
      path: process.env.PROOF + (fromHistory ? '/mobile.png' : '/desktop.png'),
    })
    assert.equal(requests.length, 1)
    assert.ok(!requests[0].review)
    const correct = score === 100
    const label = correct ? '정답' : '부분 정답'
    if (fromHistory) await go('history:' + question.id)
    const panel = fromHistory ? history : feedback
    assert.match(await panel.innerText(), /추가 비용/)
    await panel.locator(recheck).first().dblclick()
    await panel.getByText(astra.explanation, { exact: true }).waitFor()
    if (fromHistory) {
      assert.equal(await history.locator(recheck).count(), 0)
      await go('close')
    }
    assert.equal(await feedback.locator('h3').innerText(), label)
    assert.match(await feedback.innerText(), new RegExp(score + '\\s*/\\s*100'))
    assert.equal(await feedback.locator(recheck).count(), 0)
    assert.equal(requests[1].review, true)
    for (const body of requests) {
      assert.equal(body.id, question.id)
      assert.equal(body.answer, answer)
    }
    await page.locator('.account', { hasText: '동기화 완료' }).waitFor()
    await page.reload()
    await page.locator('.account', { hasText: '동기화 완료' }).waitFor()
    assert.match(
      await page.innerText('.progress'),
      correct
        ? /제출 1개\s*\/\s*현재 정답 1개/
        : /제출 1개\s*\/\s*현재 정답 0개/,
    )
    await go('bank')
    await go('history:' + question.id)
    assert.equal(await history.count(), 1)
    assert.equal(await history.locator(':scope > b').first().innerText(), label)
    assert.equal(await history.locator(recheck).count(), 0)
    await history.locator('.first-grade summary').click()
    await checkLayout(history.locator('.first-grade'))
    checkReports(await history.innerText())
    await go('close')
    await go('home')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      go('studylog'),
    ])
    const log = await fs.readFile(await download.path(), 'utf8')
    assert.match(
      log,
      correct
        ? /직접 풀이 1회 \(정답 1, 부분 정답 0, 오답 0\)/
        : /직접 풀이 1회 \(정답 0, 부분 정답 1, 오답 0\)/,
    )
    assert.match(log, /재풀이 0문제, 0회/)
    checkReports(log)
    assert.ok(log.includes(sol.example))
    assert.ok(log.includes('60/100') && log.includes(score + '/100'))
    if (correct) {
      await go('bank')
      await go('history:' + question.id)
      await page.locator('dialog .retry').click()
      await page.waitForSelector('dialog .retry[aria-pressed=true]')
      await go('close')
      await go('notes')
      await go('selected')
      assert.equal(await page.locator('article').count(), 1)
    }
    assert.equal(requests.length, 2, 'Expected one grade and one review')
    assert.deepEqual(errors, [])
    console.log(
      'PASS Sol 60 → Astra ' +
        score +
        ', one attempt after reload, both reports in history and export',
    )
  } finally {
    await page.close()
  }
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    await checkReview(browser, 100)
    // Even if the second grade is partial, no further review should be offered.
    await checkReview(browser, 80, true)
  } finally {
    await browser.close()
  }
}

run().catch((e) => {
  console.error(String(e.stack).replaceAll(secret, '[test]').slice(0, 900))
  process.exitCode = 1
})
