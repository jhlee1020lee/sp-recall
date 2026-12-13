import { finalizeEvent, verifyEvent, getPublicKey } from './nostr.js'

// One-shot encrypted messages. Independent keys and authors from the study history.
export const servers = [
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://relay.nostr.net',
]
const kind = 21078,
  utf8 = new TextEncoder(),
  seconds = () => Math.floor(Date.now() / 1000)
const encode = (bytes) => btoa(String.fromCharCode(...bytes))
const decode = (str) => Uint8Array.from(atob(str), (ch) => ch.charCodeAt(0))
export async function channel(raw) {
  const root = await crypto.subtle.importKey('raw', raw, 'HKDF', false, [
    'deriveBits',
  ])
  const derive = async (role) =>
    new Uint8Array(
      await crypto.subtle.deriveBits(
        {
          name: 'HKDF',
          salt: utf8.encode('sp-recall.grading.v1'),
          info: utf8.encode(role),
          hash: 'SHA-256',
        },
        root,
        256,
      ),
    )
  const keys = [await derive('request'), await derive('response')],
    pub = keys.map((k) => getPublicKey(k))
  const aes = await crypto.subtle.importKey(
    'raw',
    await derive('body'),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  )
  const params = (iv, role, id) => ({
    name: 'AES-GCM',
    iv,
    additionalData: utf8.encode(kind + '/' + role + '/' + id),
  })
  return {
    filter(role) {
      return { authors: [pub[role]], kinds: [kind], limit: 0 }
    },
    async seal(role, id, body) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const ct = await crypto.subtle.encrypt(
        params(iv, role, id),
        aes,
        utf8.encode(JSON.stringify(body)),
      )
      return finalizeEvent(
        {
          kind,
          created_at: seconds(),
          tags: [['d', id]],
          content: encode(iv) + encode(new Uint8Array(ct)),
        },
        keys[role],
      )
    },
    async read(role, ev, expected) {
      const id = ev?.tags?.[0]?.[1]
      if (
        !ev ||
        ev.kind !== kind ||
        ev.pubkey !== pub[role] ||
        ev.tags?.[0]?.[0] !== 'd' ||
        typeof id !== 'string' ||
        !/^[a-f0-9-]{36}$/.test(id) ||
        (expected && expected !== id) ||
        !Number.isInteger(ev.created_at) ||
        Math.abs(seconds() - ev.created_at) > 90 ||
        typeof ev.content !== 'string' ||
        ev.content.length > 36000 ||
        !verifyEvent(ev)
      )
        throw Error('invalid')
      const bytes = decode(ev.content)
      const data = await crypto.subtle.decrypt(
        params(bytes.slice(0, 12), role, id),
        aes,
        bytes.slice(12),
      )
      return { id, body: JSON.parse(new TextDecoder().decode(data)) }
    },
  }
}

export function validGrade(g) {
  return (
    Number.isInteger(g?.score) &&
    g.score >= 0 &&
    g.score <= 100 &&
    ['good', 'missing', 'explanation', 'example'].every(
      (k) => typeof g[k] === 'string' && g[k].length <= 2000,
    ) &&
    Boolean(g.explanation.trim() && g.example.trim())
  )
}

export function eligible(q, answer) {
  return !!(
    q &&
    !q.opts &&
    q.kind !== '플래시카드' &&
    typeof q.q === 'string' &&
    q.q &&
    q.why &&
    typeof answer === 'string' &&
    answer.trim() &&
    answer.length <= 6000 &&
    !/(?:sk-(?:proj-|svcacct-)?[\w-]{16,}|https?:\/\/\S*sp-recall\/?#\S+|-----BEGIN [^-\n]*PRIVATE KEY-----)/i.test(
      answer,
    )
  )
}

export async function requestGrade(
  raw,
  q,
  answer,
  onReady = () => {},
  review = false,
) {
  if (!eligible(q, answer)) throw Error('answer')
  const ch = await channel(raw),
    id = crypto.randomUUID(),
    event = await ch.seal(0, id, { id: q.id, answer, review })
  return new Promise((resolve, reject) => {
    let done = false,
      ack = false
    const sockets = []
    let timer = setTimeout(() => finish('offline'), 11500)
    function finish(err, data) {
      if (done) return
      done = true
      clearTimeout(timer)
      for (const ws of sockets) ws.close()
      if (err) reject(Error(err))
      else resolve(data)
    }
    for (const url of servers) {
      try {
        const ws = new WebSocket(url),
          sub = crypto.randomUUID()
        sockets.push(ws)
        ws.onopen = () => ws.send(JSON.stringify(['REQ', sub, ch.filter(1)]))
        let sent = false
        ws.onmessage = async (m) => {
          try {
            if (done || typeof m.data !== 'string' || m.data.length > 40000)
              return
            const [op, sid, ev] = JSON.parse(m.data)
            if (sid !== sub) return
            if (op === 'EOSE' && !sent && !ack) {
              sent = true
              ws.send(JSON.stringify(['EVENT', event]))
            }
            if (op !== 'EVENT') return
            const { body } = await ch.read(1, ev, id)
            if (done) return
            if (body?.status === 'started' && !ack) {
              ack = true
              clearTimeout(timer)
              timer = setTimeout(() => finish('timeout'), 55000)
              onReady()
            } else if (body?.status === 'error')
              finish(body.error || 'unavailable')
            else if (body?.status === 'ok' && validGrade(body.grade)) {
              if (review && body.grade.model !== 'gpt-6.3-astra')
                finish('unavailable')
              else finish(null, body.grade)
            }
          } catch {}
        }
      } catch {}
    }
  })
}

export const aiMark = (score) =>
  score === 100 ? '정답' : score === 0 ? '오답' : '부분'
export const modelName = (ai) =>
  ({
    'gpt-6.2-sol': 'GPT-6.2 Sol',
    'gpt-6.3-astra': 'GPT-6.3 Astra',
    'gpt-5.4-mini': 'GPT-5.4 mini',
  })[ai?.model] || 'GPT-5.4 mini'

// Retain the original encrypted attempt. Reviews may arrive first on a second device.
export function withReviews(rows) {
  const latest = new Map()
  for (const r of rows)
    if (
      r.type === 'review' &&
      r.ai?.model === 'gpt-6.3-astra' &&
      validGrade(r.ai)
    )
      latest.set(r.target, r)
  return rows
    .filter((r) => r.type !== 'review')
    .map((r) => {
      const v = latest.get(r.uid)
      if (
        !v ||
        r.type !== 'attempt' ||
        r.id !== v.id ||
        r.result !== '부분' ||
        !validGrade(r.ai)
      )
        return r
      return {
        ...r,
        firstAI: r.ai,
        reviewTime: v.t,
        ai: v.ai,
        result: aiMark(v.ai.score),
      }
    })
}
