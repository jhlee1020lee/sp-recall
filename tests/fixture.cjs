// Test-only encrypted fixtures. No real account, saved study data or paid API.
const crypto = require('node:crypto')
const fs = require('node:fs')
const deck = JSON.parse(
  fs.readFileSync(__dirname + '/../docs/legacy-prompts.json', 'utf8'),
)
const pdf = fs.readFileSync(__dirname + '/fixtures/legacy-basis.pdf')
async function installRoom(page) {
  let files
  await page.route(/\/(deck|userid|notes)\.bin(\?|$)/, (route) => {
    const name = new URL(route.request().url()).pathname
      .split('/')
      .at(-1)
      .split('.')[0]
    return route.fulfill({
      body: files[name],
      contentType: 'application/octet-stream',
    })
  })
  return function select(raw = crypto.randomBytes(32)) {
    const secret = raw.toString('base64url')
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
    files = {
      deck: seal('deck', JSON.stringify(deck)),
      userid: seal('userid', secret),
      notes: seal('notes', pdf),
    }
    return raw
  }
}
module.exports = { installRoom }
