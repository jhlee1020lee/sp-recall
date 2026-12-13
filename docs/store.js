import { finalizeEvent, verifyEvent, getPublicKey } from './nostr.js'
const enc = new TextEncoder(),
  dec = new TextDecoder()
const buf = (s) =>
  Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0),
  )
const str = (a) => Array.from(a, (b) => String.fromCharCode(b)).join('')
let key,
  space,
  loaded = false,
  syncing,
  again,
  delay
const logs = new Map()
export const state = { name: '', status: '기기 저장', missing: false }
export function all() {
  return [...logs.values()].sort(
    (a, b) => a.t - b.t || a.uid.localeCompare(b.uid),
  )
}
export async function asset(id) {
  if (!/^[a-z]+\d*$/.test(id)) throw Error('asset')
  if (!state.personal && id === 'notes') {
    const r = await fetch('practice.pdf?v=6')
    if (!r.ok) throw Error('fetch')
    return r.arrayBuffer()
  }
  const response = await fetch(id + '.bin?v=6', { cache: 'no-cache' })
  if (!response.ok) throw Error('fetch')
  return open(id, new Uint8Array(await response.arrayBuffer()))
}
async function open(id, cipher) {
  return crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: cipher.slice(0, 12),
      additionalData: enc.encode(id),
    },
    key,
    cipher.slice(12),
  )
}
async function seal(id, row) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(id) },
    key,
    enc.encode(JSON.stringify(row)),
  )
  return btoa(str(iv) + str(new Uint8Array(ct)))
}
function valid(row) {
  return (
    row &&
    /^[a-f0-9-]{36}$/.test(row.uid) &&
    typeof row.id === 'string' &&
    Number.isFinite(row.t) &&
    ((row.type === 'profile' && row.uid === profile) ||
      (row.type === 'pin' && typeof row.value === 'boolean') ||
      (row.type === 'review' &&
        typeof row.target === 'string' &&
        /^[a-f0-9-]{36}$/.test(row.target) &&
        row.ai?.model === 'gpt-6.3-astra' &&
        Number.isInteger(row.ai.score)) ||
      (row.type === 'attempt' &&
        ['오답', '정답', '부분', '해설'].includes(row.result)))
  )
}
async function absorb(id, raw) {
  const row = JSON.parse(dec.decode(await open(id, buf(raw))))
  if (
    !valid(row) ||
    id !== space + row.uid ||
    !Number.isFinite(row.t) ||
    !row.id ||
    typeof row.uid !== 'string'
  )
    throw Error('data')
  logs.set(row.uid, row)
}
function normalized(s) {
  const name = s.trim().normalize('NFKC').toLowerCase().normalize('NFC')
  if (!/^[가-힣a-z0-9_-]{1,32}$/.test(name) || !/[가-힣a-z0-9]/.test(name))
    throw Error('format')
  return name
}
async function derive(name) {
  const input = await crypto.subtle.importKey(
    'raw',
    enc.encode(name),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  return new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: enc.encode('sp-recall.id-only.2026.v3'),
        iterations: 600000,
        hash: 'SHA-256',
      },
      input,
      256,
    ),
  )
}
const cipherKey = (raw) =>
  crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
const namespace = async (raw) =>
  'spr1-' +
  btoa(str(new Uint8Array(await crypto.subtle.digest('SHA-256', raw))))
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 16) +
  '-'
const profile = '00000000-0000-4000-8000-000000000001'
const aliasKey = (ns) => 'sp-alias:' + ns
async function oldKey(secret) {
  if (/^[\w-]{43}$/.test(secret)) return buf(secret)
  if (!/^[a-z0-9]{20}$/.test(secret.toLowerCase().replace(/[\s-]/g, ''))) return
  try {
    return await identity(secret)
  } catch (e) {
    if (e.name !== 'OperationError') throw e
  }
}
// The sign-in record has its own address inside the chosen ID's namespace.
// It never belongs to the private room's study log, backup or sync queue.
const mobileSlot = '00000000-0000-4000-8000-000000000002'
const mobileScope = (ns) => 'sp-recall:personal-login:v1:' + ns
async function unwrap(raw, data, scope) {
  const bytes = buf(data)
  if (bytes.length !== 60) throw Error('linkError')
  const material = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: bytes.slice(0, 12),
      additionalData: enc.encode(scope),
    },
    await cipherKey(raw),
    bytes.slice(12),
  )
  return new Uint8Array(material)
}
async function wrap(raw, material, scope) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(scope) },
    await cipherKey(raw),
    material,
  )
  return btoa(str(iv) + str(new Uint8Array(data)))
}
const same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i])
async function inspectName(raw, ns) {
  // Look up the alias without changing the logged-in room's identity.
  const sk = await signingKey(raw),
    author = getPublicKey(sk)
  const filter = { authors: [author], kinds: [30078], limit: 2 }
  const results = await Promise.allSettled(
    relays.map((url) => relay(url, filter, [], author, true)),
  )
  const active = results.filter((r) => r.status === 'fulfilled')
  if (results.some((r) => r.reason?.message === 'linkError'))
    throw Error('linkError')
  const rows = active.flatMap((r) => r.value)
  const links = rows.filter((x) => x.tags[0][1] === mobileSlot)
  const practice = rows.length > links.length
  if (links.length && practice) throw Error('conflict')
  if (!rows.length && active.length < 2) throw Error('unreachable')
  let material = null
  for (const row of links) {
    let decoded
    try {
      decoded = await unwrap(raw, row.content, mobileScope(ns))
    } catch {
      throw Error('linkError')
    }
    if (material && !same(material, decoded)) throw Error('conflict')
    material = decoded
  }
  return { sk, author, practice, material, links, active: active.length }
}
async function resolve(secret, signup) {
  let raw = await oldKey(secret)
  if (raw) return { raw, personal: true }
  const name = normalized(secret)
  raw = await derive(name)
  const ns = await namespace(raw)
  const cached = localStorage[aliasKey(ns)]
  if (cached) {
    try {
      return { raw: await unwrap(raw, cached, ns), personal: true, name }
    } catch {
      throw Error('linkError')
    }
  }
  const local = Object.keys(localStorage).some((k) => k.startsWith(ns))
  if (local) return { raw, name, personal: false }
  const account = await inspectName(raw, ns)
  if (account.material) {
    if (signup) throw Error('taken')
    return { raw: account.material, name, personal: true, remote: true }
  }
  if (account.practice && signup) throw Error('taken')
  if (!account.practice && !signup) throw Error('unknown')
  return { raw, name, personal: false, empty: !account.practice }
}
async function cacheName(name, ns, mobile) {
  localStorage['spr-alias-name'] = await seal('local-alias', {
    name,
    ns,
    mobile,
  })
  state.name = name
  state.mobile = mobile
}
export async function bindAlias(text, portable = false) {
  if (!loaded || !state.personal) throw Error('private')
  const name = normalized(text)
  if (await oldKey(name)) throw Error('reserved')
  const raw = await derive(name),
    ns = await namespace(raw)
  const cached = localStorage[aliasKey(ns)]
  const material = await identity(state.legacy)
  if (Object.keys(localStorage).some((k) => k.startsWith(ns)))
    throw Error('taken')
  if (cached && !same(await unwrap(raw, cached, ns), material))
    throw Error('taken')
  const info = await inspectName(raw, ns)
  if (info.practice || (info.material && !same(info.material, material)))
    throw Error('taken')
  if (portable) {
    if (info.active < 2) throw Error('unreachable')
    // A retry after a partial write repairs the same signed event.
    const existing = info.links.sort(
      (a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id),
    )[0]
    const record =
      existing ||
      finalizeEvent(
        {
          kind: 30078,
          created_at: Math.floor(Date.now() / 1000),
          tags: [['d', mobileSlot]],
          content: await wrap(raw, material, mobileScope(ns)),
        },
        info.sk,
      )
    const filter = {
      authors: [info.author],
      kinds: [30078],
      '#d': [mobileSlot],
      limit: 1,
    }
    const matches = (items) =>
      items.some(
        (x) =>
          x.id === record.id &&
          x.content === record.content &&
          x.tags[0][1] === mobileSlot,
      )
    const results = await Promise.allSettled(
      relays.map(async (url) => {
        try {
          if (
            !existing ||
            !matches(await relay(url, filter, [], info.author, true))
          )
            await relay(url, filter, [record], info.author, true)
        } catch {
          /* A missing acknowledgement is not a readback. */
        }
        const fresh = await relay(url, filter, [], info.author, true)
        return matches(fresh)
      }),
    )
    const copies = results.filter(
      (r) => r.status === 'fulfilled' && r.value,
    ).length
    if (copies < 2) throw Error('linkPending')
  }
  const old = localStorage['spr-alias-name']
  localStorage[aliasKey(ns)] = await wrap(raw, material, ns)
  await cacheName(name, ns, portable || !!info.material)
  if (old) {
    try {
      const prev = JSON.parse(dec.decode(await open('local-alias', buf(old))))
      if (prev.ns !== ns) localStorage.removeItem(aliasKey(prev.ns))
    } catch {}
  }
  return name
}

async function lookup() {
  // The profile is an ordinary authenticated encrypted event, never an ID in plaintext.
  const results = await Promise.allSettled(relays.map(pull))
  const local = logs.size > 0
  if (!local && results.filter((x) => x.status === 'fulfilled').length < 2)
    throw Error('unreachable')
  return local
}
async function createProfile() {
  const row = { type: 'profile', uid: profile, id: 'profile', t: Date.now() }
  const id = space + profile
  localStorage.setItem(id, await seal(id, row))
  logs.set(profile, row)
}
export async function unlock(secret, signup = false) {
  if (loaded) throw Error('session')
  const { raw, name, personal, remote, empty } = await resolve(
    secret.trim(),
    signup,
  )
  if (signup && personal) throw Error('taken')
  logs.clear()
  peers.clear()
  seen.clear()
  state.missing = false
  key = await cipherKey(raw)
  space = await namespace(raw)
  await setup(raw)
  for (const id of Object.keys(localStorage))
    if (id.startsWith(space)) {
      try {
        await absorb(id, localStorage.getItem(id))
      } catch {
        state.missing = true
      }
    }
  state.personal = personal
  state.legacy = ''
  state.name = name || ''
  state.mobile = false
  let deck
  if (personal) {
    deck = JSON.parse(dec.decode(await asset('deck')))
    state.legacy = dec.decode(await asset('userid'))
    if (remote) {
      const aliasNS = await namespace(await derive(name))
      await cacheName(name, aliasNS, true)
    } else if (localStorage['spr-alias-name']) {
      try {
        const record = JSON.parse(
          dec.decode(
            await open('local-alias', buf(localStorage['spr-alias-name'])),
          ),
        )
        if (!name || name === record.name) {
          state.name = record.name
          state.mobile = Boolean(record.mobile)
        }
      } catch {}
    }
  } else {
    const exists = logs.size > 0 || (!empty && (await lookup()))
    if (exists && signup) throw Error('taken')
    if (!exists && !signup) throw Error('unknown')
    const res = await fetch('practice.json?v=6', { cache: 'no-cache' })
    if (!res.ok) throw Error('fetch')
    deck = await res.json()
    if (!logs.has(profile)) await createProfile()
  }
  if (!Array.isArray(deck) || !deck.length) throw Error('fetch')
  state.runKey = personal ? 'spr-session:queue' : 'progress:' + space
  loaded = true
  return deck
}

export async function save(row) {
  if (!loaded) throw Error('locked')
  const uid = crypto.randomUUID(),
    id = space + uid
  row = { ...row, t: Date.now(), uid }
  const value = await seal(id, row)
  localStorage.setItem(id, value)
  logs.set(uid, row)
  {
    state.status = '저장 중'
    dispatchEvent(new Event('cloud'))
    clearTimeout(delay)
    delay = setTimeout(sync, 250)
  }
  return uid
}
let order = 0
export async function saveRun(id, data) {
  const ticket = ++order
  if (data === null) {
    localStorage.removeItem(id)
    return
  }
  const value = await seal(id, data)
  if (ticket === order) localStorage.setItem(id, value)
}
export async function readRun(id) {
  try {
    return JSON.parse(dec.decode(await open(id, buf(localStorage.getItem(id)))))
  } catch {
    return null
  }
}
export async function backup() {
  const rows = {}
  for (const id of Object.keys(localStorage))
    if (id.startsWith(space)) rows[id] = localStorage.getItem(id)
  return JSON.stringify({ version: 1, rows })
}
export async function restore(file) {
  const data = JSON.parse(await file.text())
  const pairs = Object.entries(data.rows)
  if (
    data.version !== 1 ||
    !pairs.length ||
    pairs.some(([id]) => !id.startsWith(space))
  )
    throw Error('file')
  // Validate the complete file before changing this room.
  for (const [id, raw] of pairs) {
    const row = JSON.parse(dec.decode(await open(id, buf(raw))))
    if (!valid(row) || id !== space + row.uid) throw Error('file')
  }
  for (const [id, raw] of pairs) {
    if (localStorage.getItem(id) !== null) continue
    localStorage.setItem(id, raw)
    await absorb(id, raw)
  }
  sync()
}
const relays = [
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://relay.nostr.net',
]
let signer,
  pub,
  lastCheck = 0
export async function identity(s) {
  s = s.trim()
  if (/^[\w-]{43}$/.test(s)) return buf(s)
  const id = s.toLowerCase().replace(/[\s-]/g, '')
  if (!/^[a-z0-9]{20}$/.test(id)) throw Error('format')
  const res = await fetch('access.bin', { cache: 'no-cache' })
  if (!res.ok) throw Error('fetch')
  const bytes = new Uint8Array(await res.arrayBuffer())
  const input = await crypto.subtle.importKey(
    'raw',
    enc.encode(id),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  const wrapping = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: bytes.slice(0, 16),
      iterations: 600000,
      hash: 'SHA-256',
    },
    input,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  )
  return new Uint8Array(
    await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: bytes.slice(16, 28),
        additionalData: enc.encode('sp-v1'),
      },
      wrapping,
      bytes.slice(28),
    ),
  )
}
async function signingKey(raw) {
  const root = await crypto.subtle.importKey('raw', raw, 'HKDF', false, [
    'deriveBits',
  ])
  return new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: enc.encode('recall.sync.v1'),
        info: enc.encode('signing only'),
      },
      root,
      256,
    ),
  )
}
async function setup(raw) {
  signer = await signingKey(raw)
  pub = getPublicKey(signer)
}
function notify(status) {
  state.status = status
  dispatchEvent(new Event('cloud'))
}
const seen = new Map()
const peers = new Map()
function relay(url, filter, batch = [], author = pub, strict = false) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url),
      rows = [],
      sub = crypto.randomUUID()
    const timer = setTimeout(() => finish(false), 5200)
    let ended = false
    function finish(ok, reason = 'offline') {
      if (ended) return
      ended = true
      clearTimeout(timer)
      ws.close()
      if (ok) resolve(rows)
      else reject(Error(reason))
    }
    ws.onclose = ws.onerror = () => finish(false)
    ws.onopen = () => {
      for (const ev of batch) ws.send(JSON.stringify(['EVENT', ev]))
      if (!batch.length) ws.send(JSON.stringify(['REQ', sub, filter]))
    }
    const acks = new Set()
    ws.onmessage = (m) => {
      try {
        const [op, id, ev] = JSON.parse(m.data)
        if (op === 'OK' && batch.some((x) => x.id === id)) {
          if (ev !== true) return finish(false)
          acks.add(id)
          if (acks.size === batch.length)
            ws.send(JSON.stringify(['REQ', sub, filter]))
        }
        if (id !== sub) return
        if (op === 'EOSE') finish(true)
        if (op === 'CLOSED') finish(false)
        if (strict && op === 'EVENT') {
          if (
            ev?.kind !== 30078 ||
            ev.pubkey !== author ||
            typeof ev.content !== 'string' ||
            ev.content.length >= 40000 ||
            ev.tags?.[0]?.[0] !== 'd' ||
            !/^[a-f0-9-]{36}$/.test(ev.tags[0][1]) ||
            (filter['#d'] && !filter['#d'].includes(ev.tags[0][1])) ||
            !verifyEvent(ev)
          )
            return finish(false, 'linkError')
          rows.push(ev)
          return
        }
        if (
          op === 'EVENT' &&
          ev.kind === 30078 &&
          ev.pubkey === author &&
          ev.content.length < 40000 &&
          typeof ev.tags?.[0]?.[1] === 'string'
        ) {
          const d = ev.tags[0][1]
          if (
            ev.tags[0][0] === 'd' &&
            /^[a-f0-9-]{36}$/.test(d) &&
            ((seen.get(ev.id) === ev.content && seen.get(d) === ev.id) ||
              verifyEvent(ev))
          )
            rows.push(ev)
        }
      } catch {
        if (strict) finish(false, 'linkError')
      }
    }
  })
}
async function pull(url) {
  const known = new Set()
  let until,
    remaining = true
  for (let i = 0; i < 25 && remaining; i++) {
    const events = await relay(url, {
      authors: [pub],
      kinds: [30078],
      limit: 200,
      ...(until ? { until } : {}),
    })
    for (const ev of events) {
      const uid = ev.tags[0][1],
        id = space + uid
      if (uid === mobileSlot) throw Error('conflict')
      if (localStorage.getItem(id) === null) {
        await absorb(id, ev.content)
        localStorage.setItem(id, ev.content)
      }
      if (localStorage.getItem(id) === ev.content) {
        known.add(uid)
        seen.set(uid, ev.id)
        seen.set(ev.id, ev.content)
      }
    }
    if (events.length < 200) remaining = false
    else until = Math.min(...events.map((e) => e.created_at)) - 1
  }
  peers.set(url, known)
  return url
}
async function upload(url, rows) {
  const known = peers.get(url)
  const batch = rows
    .filter((r) => !known.has(r.uid))
    .slice(-6)
    .map((r) => {
      const id = space + r.uid
      return finalizeEvent(
        {
          kind: 30078,
          created_at: Math.floor(r.t / 1000),
          tags: [['d', r.uid]],
          content: localStorage.getItem(id),
        },
        signer,
      )
    })
  if (batch.length) {
    const found = await relay(
      url,
      {
        authors: [pub],
        kinds: [30078],
        '#d': batch.map((ev) => ev.tags[0][1]),
      },
      batch,
    )
    for (const ev of found)
      if (batch.some((sent) => sent.id === ev.id)) known.add(ev.tags[0][1])
  }
  return rows.every((r) => known.has(r.uid))
}
export async function sync() {
  if (!loaded || !signer) return
  if (syncing) {
    again = true
    return syncing
  }
  syncing = (async () => {
    try {
      notify('동기화 중')
      const online = (await Promise.allSettled(relays.map(pull)))
        .filter((r) => r.status === 'fulfilled')
        .map((r) => r.value)
      if (!online.length) throw Error('offline')
      const rows = all()
      const done = (
        await Promise.allSettled(online.map((url) => upload(url, rows)))
      ).filter((r) => r.value === true).length
      const left = online.some(
        (url) => rows.filter((r) => !peers.get(url).has(r.uid)).length > 0,
      )
      if (left && rows.length > 6 && done < 2) {
        clearTimeout(delay)
        delay = setTimeout(sync, 7000)
      }
      if (rows.length !== logs.size || again) {
        again = true
        return
      }
      notify(
        done >= 2
          ? '동기화 완료'
          : done === 1
            ? '1곳에 저장됨'
            : '동기화 재시도',
      )
    } catch {
      notify('동기화 재시도')
    }
  })()
  await syncing
  syncing = null
  lastCheck = Date.now()
  if (again) {
    again = false
    sync()
  }
}
addEventListener('online', sync)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - lastCheck > 2500) sync()
})
setInterval(() => {
  if (!document.hidden && loaded) sync()
}, 55000)
addEventListener('storage', async (e) => {
  if (loaded && e.key?.startsWith(space) && e.newValue) {
    await absorb(e.key, e.newValue)
    dispatchEvent(new Event('cloud'))
  }
})
