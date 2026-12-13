const { chromium } = require(process.env.PW_PATH || 'playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')

const base = new URL(process.argv[2] || 'http://127.0.0.1:18843/')
const alias = '기록내려받기테스트'

async function download(page) {
  const button = page.locator('[data-go="studylog"]')
  await button.waitFor()
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  )
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    button.click(),
  ])
  assert.match(file.suggestedFilename(), /\.md$/i)
  assert.ok(!file.suggestedFilename().includes(alias))
  const md = await fs.readFile(await file.path(), 'utf8')
  assert.ok(!md.includes(alias))
  assert.match(md, /# 시스템프로그래밍 학습 기록/)
  assert.match(md, /직접 풀이 2회 \(정답 1, 부분 정답 0, 오답 1\)/)
  assert.match(md, /문제별 마지막 풀이 1개 \(정답 1, 부분 정답 0, 오답 0\)/)
  assert.match(md, /현재 북마크 1개/)
  assert.match(md, /### P24F-01[\s\S]+해설만 봄[\s\S]+이전 연습의 초안/)
  assert.match(md, /### Q13-1[\s\S]+1차 풀이 \/ 오답[\s\S]+2차 풀이 \/ 정답/)
  return md.replace(/^저장 시각 .*$/m, '')
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    const p = await browser.newPage({
      viewport: { width: 360, height: 760 },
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

    await go('bank')
    await go('one:P24F-01')
    await go('pin:P24F-01')
    await p.waitForSelector('.star.on')
    await p.fill('#answer', '이전 연습의 초안')
    await go('reveal')
    await go('next')
    await p.waitForSelector('.rows')
    await go('return')
    await go('one:Q13-1')
    for (const choice of [1, 0]) {
      await go('pick:' + choice)
      await go('submit')
      await go('next')
      await p.waitForSelector('.rows')
      if (choice === 1) await go('again')
    }
    const finish = await download(p)
    await go('home')
    await p.waitForSelector('.hero')
    assert.equal(await download(p), finish)
    assert.deepEqual(errors, [])
    console.log(
      'Personal study log OK (360px, finish and home, two sessions and retry)',
    )
  } finally {
    await browser.close()
  }
}

run().catch((e) => {
  console.error(String(e).slice(0, 400))
  process.exitCode = 1
})
