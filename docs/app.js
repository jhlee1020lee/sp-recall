import {
  unlock,
  asset,
  all,
  save,
  backup,
  restore,
  sync,
  state,
  saveRun,
  readRun,
  bindLocalAlias,
} from './store.js?v=3'
const $ = (s) => document.querySelector(s),
  m = $('main'),
  pop = $('dialog')
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  )
const names = [
  '프로세스',
  '예외와 시스템 콜',
  '신호',
  '네트워크 주소',
  '소켓 입출력',
]
const marks = ['오답', '부분', '해설', '정답'],
  label = (x) =>
    ({ 부분: '부분 정답', 해설: '해설만 봄', 정답: '정답', 오답: '오답' })[x] ||
    '미풀이'
const btn = (action, txt, css = '') =>
  '<button data-go="' +
  esc(action) +
  '" class="' +
  css +
  '">' +
  txt +
  '</button>'
const bar = (num, total) =>
  '<progress max="' + (total || 1) + '" value="' + num + '"></progress>'
let deck = [],
  by = {},
  route = 'home',
  keyText,
  queue = [],
  pos = 0,
  phase = '',
  draft = '',
  choice = null,
  view = {},
  filter = {},
  timer,
  activeReview = [],
  round = [],
  busy = false,
  cache = new Map()
let savedRun,
  originView,
  previousCount = -1
function toast(txt) {
  ;(pop.open ? pop : document.body).append($('#toast'))
  $('#toast').textContent = txt
  clearTimeout(timer)
  timer = setTimeout(() => ($('#toast').textContent = ''), 3700)
}
function modal(s) {
  document.body.append($('#toast'))
  pop.innerHTML =
    '<div class="dialog">' + btn('close', '×', 'close') + s + '</div>'
  if (!pop.open) pop.showModal()
}
const errors = {
  format: '한글, 영문, 숫자, 하이픈, 밑줄로 1~32자를 입력해 주세요.',
  unknown: '등록되지 않은 아이디예요. 이 아이디로 바로 가입할 수 있어요.',
  taken: '이미 등록된 아이디예요. 본인 아이디라면 로그인하세요.',
  reserved: '다른 아이디를 사용해 주세요.',
  unreachable:
    '동기화 서버에 연결할 수 없어요. 네트워크를 확인하고 다시 시도하세요.',
  fetch: '자료를 불러오지 못했어요. 연결을 확인한 뒤 다시 시도하세요.',
  session: '창을 새로고침한 뒤 다시 시도하세요.',
}
function welcome(signup = false, value = '', reason = '') {
  const title = signup ? '새 연습방 만들기' : '시스템프로그래밍'
  const undo = reason === 'unknown' || reason === 'taken'
  const warn =
    '아이디만으로 로그인해요. 다른 사람도 아이디를 알면 기록을 보고 바꿀 수 있어요. 실명 대신 추측하기 어려운 아이디를 쓰세요.'
  m.innerHTML =
    '<section class="gate"><div class="splash"><img src="terminal.svg" alt=""><div class="kicker">SYSTEM PROGRAMMING</div><h2>한 문제씩 풀고,<br>틀린 문제는 한곳에서.</h2><p>13~17강　/　124개 학습 항목</p></div>' +
    '<div class="auth"><div class="auth-tabs">' +
    btn('signin', '로그인', !signup ? 'here' : '') +
    btn('signup', '회원가입', signup ? 'here' : '') +
    '</div>' +
    '<h1>' +
    title +
    '</h1><p>' +
    (signup
      ? '아이디만 정하면 연습 문제 124개를 풀 수 있어요. 기존 기출 원문과 오답은 개인 링크로 열어 주세요.'
      : '한글 아이디나 기존 개인 아이디로 이어서 공부하세요.') +
    '</p>' +
    '<form><label for="idText">아이디</label><div class="inputwrap"><input id="idText" name="studyID" type="text" aria-label="아이디" placeholder="한글, 영문, 숫자 사용 가능" maxlength="128" required autocomplete="off" autocapitalize="none" spellcheck="false" value="' +
    esc(value) +
    '"></div>' +
    '<label class="check"><input type="checkbox"> 이 기기에 아이디 기억하기</label><p role="alert" class="alert">' +
    esc(errors[reason] || reason) +
    '</p>' +
    '<button class="primary">' +
    (signup ? '가입하고 시작하기 →' : '로그인 →') +
    '</button></form>' +
    '<div class="switch">' +
    (signup ? '이미 가입했나요? ' : '처음 방문했나요? ') +
    btn(
      signup ? 'signin' : 'signup',
      undo
        ? signup
          ? '이 아이디로 로그인'
          : '이 아이디로 가입'
        : signup
          ? '로그인'
          : '회원가입',
      'link',
    ) +
    '</div>' +
    '<p class="warning">' +
    warn +
    '</p></div></section>'
  $('form').onsubmit = (e) => {
    e.preventDefault()
    if (busy) return
    let id = $('#idText').value.trim()
    const prefix = location.origin + location.pathname + '#'
    if (id.startsWith(prefix)) {
      try {
        id = decodeURIComponent(id.slice(prefix.length)).replace(/^setup=/, '')
      } catch {}
    }
    id = id.normalize('NFKC').normalize('NFC')
    const keep = $('input[type=checkbox]').checked
    enter(id, keep, signup)
  }
}
let accessToken,
  openingAlias = false
async function enter(secret, keep = false, signup = false, fromLink = false) {
  if (busy) return
  busy = true
  if ($('form')) {
    const button = $('form .primary')
    document
      .querySelectorAll('.gate button')
      .forEach((b) => (b.disabled = true))
    button.disabled = true
    button.textContent = signup ? '아이디 확인 중…' : '공부방 확인 중…'
    $('#idText').readOnly = true
    $('input[type=checkbox]').disabled = true
  } else m.innerHTML = '<p class="wait">공부방을 여는 중…</p>'
  try {
    deck = await unlock(secret, signup)
    by = Object.fromEntries(deck.map((q) => [q.id, q]))
    keyText = state.name || state.legacy
    accessToken = state.personal ? state.legacy : keyText
    sessionStorage['sp-access'] = accessToken
    if (keep) localStorage['sp-access'] = accessToken
    else if (localStorage['sp-access'] !== accessToken)
      localStorage.removeItem('sp-access')
    savedRun = await readRun(state.runKey)
    header()
    go('home')
    if (state.missing) toast('읽지 못한 기록이 있습니다. 백업을 확인하세요.')
    if (signup)
      toast(
        '가입 완료! 동기화가 끝나면 다른 기기에서도 같은 아이디로 로그인하세요.',
      )
    sync()
    if (
      state.personal &&
      (openingAlias || (!state.name && fromLink && !localStorage['sp-skipped']))
    )
      aliasForm()
  } catch (e) {
    sessionStorage.removeItem('sp-access')
    if (localStorage['sp-access'] === secret)
      localStorage.removeItem('sp-access')
    let msg = errors[e.message]
      ? e.message
      : '아이디를 확인해 주세요. 브라우저에서 사이트 데이터 저장도 허용해야 합니다.'
    if (e.name === 'TypeError') msg = 'fetch'
    welcome(signup, fromLink || secret.length > 32 ? '' : secret, msg)
    $('input[type=checkbox]').checked = keep
  } finally {
    busy = false
  }
}
function aliasForm() {
  modal(
    '<small>개인 공부방</small><h2>한글 아이디 설정</h2><p>기존 기출 원문과 오답 기록을 그대로 이용합니다. 이 브라우저에서 사용할 짧은 아이디를 정하세요.</p><form id="alias"><input type="text" id="nickname" required maxlength="32" aria-label="한글 아이디" placeholder="새 아이디" autocomplete="off" autocapitalize="none"><p class="alert" role="alert"></p><button class="primary">아이디 저장</button></form><p class="caption">다른 기기에서는 개인 링크나 QR로 한 번 연결한 뒤 그 기기에서도 아이디를 지정하세요. 원본 자료와 개인 기록은 일반 가입자에게 보이지 않습니다.</p>' +
      btn('later', '지금은 건너뛰기', 'link'),
  )
  $('#alias').onsubmit = async (e) => {
    e.preventDefault()
    const form = e.target
    const submit = form.querySelector('button')
    if (submit.disabled) return
    submit.disabled = true
    submit.textContent = '확인 중…'
    try {
      keyText = await bindLocalAlias($('#nickname').value)
      if (pop.open && form.isConnected) pop.close()
      toast('이제 이 브라우저에서 한글 아이디로 로그인하세요.')
    } catch (err) {
      form.querySelector('.alert').textContent =
        errors[err.message] || '설정하지 못했어요. 다시 시도하세요.'
    } finally {
      submit.disabled = false
      submit.textContent = '아이디 저장'
    }
  }
}

function header() {
  $('nav').innerHTML = [
    ['home', '홈'],
    ['bank', '문제은행'],
    ['cards', '플래시카드'],
    ['notes', '오답노트'],
  ]
    .map(([k, t]) => btn(k, t, route === k ? 'active' : ''))
    .join('')
  $('#account').innerHTML =
    btn(
      'account',
      '<i class="' +
        (state.status === '동기화 완료' ? 'green' : '') +
        '"></i>' +
        esc(state.status),
      'account',
    ) + btn('lock', '로그아웃', 'lock')
}
function update() {
  view = Object.fromEntries(
    deck.map((q) => [
      q.id,
      { history: [], status: q.prior, ever: !!q.prior, saved: false },
    ]),
  )
  for (const r of all()) {
    const a = view[r.id]
    if (!a || r.type === 'profile') continue
    if (r.type === 'pin') a.saved = r.value
    else if (marks.includes(r.result)) {
      a.history.push(r)
      a.status = r.result
      if (r.result !== '정답') a.ever = true
    }
  }
  for (const a of Object.values(view)) {
    a.need = !!a.status && a.status !== '정답'
    a.solved = a.status === '정답'
    a.last = a.history.at(-1)
  }
}
const stat = (q) => view[q.id]
const miss = () =>
  deck
    .filter((q) => stat(q).need)
    .sort(
      (a, b) => marks.indexOf(stat(a).status) - marks.indexOf(stat(b).status),
    )
const count = (list, check) => list.filter(check).length
const done = (list) => count(list, (q) => stat(q).solved)
const cards = (q) => q.kind === '플래시카드'
const badge = (q) =>
  '<span class="badge s' +
  marks.indexOf(stat(q).status) +
  '">' +
  (stat(q).solved && stat(q).ever ? '해결' : label(stat(q).status)) +
  '</span>'
const play = (q, txt) => btn('one:' + q.id, txt)
function go(r, opts = {}) {
  pop.close()
  route = r
  filter = opts
  header()
  render()
  scrollTo(0, 0)
}
function render() {
  update()
  if (route === 'home') home()
  else if (route === 'play') exercise()
  else if (route === 'end') finish()
  else list()
}
function resume() {
  try {
    const data = savedRun
    if (data?.ids?.every((i) => by[i]) && data.pos < data.ids.length)
      return data
  } catch {}
}
function home() {
  const wrong = miss(),
    cleared = done(deck),
    c = resume()
  const hist = deck.filter((q) => stat(q).history.length)
  const types = [
    '짧은 퀴즈',
    state.personal ? '교수 기출' : '기출 변형',
    '기출형 예상',
    '외부 변형',
    '플래시카드',
  ]
  m.innerHTML =
    '<div class="section top"><div><small>' +
    (state.personal ? '개인 공부방' : '연습 공부방') +
    '　/　13~17강</small><h1>기말고사 복습</h1></div>' +
    btn('sources', '출제 근거 ↗', 'link') +
    '</div>' +
    '<section class="hero"><div><span class="eyebrow">맞춤 복습</span><h2>' +
    (wrong.length
      ? '다시 볼 문제 <em>' + wrong.length + '</em>개'
      : '새 문제로 실력 확인') +
    '</h2><p>' +
    (wrong.length
      ? marks
          .slice(0, 3)
          .map(
            (x) => label(x) + ' ' + count(wrong, (q) => stat(q).status === x),
          )
          .join('　/　')
      : '짧은 퀴즈로 가볍게 시작해 보세요.') +
    '</p><div class="buttons">' +
    btn(
      wrong.length ? 'review' : 'quick',
      wrong.length ? '약점 복습 시작 →' : '퀴즈 시작 →',
      'primary',
    ) +
    btn('notes', '오답노트', 'white') +
    '</div></div><img alt="" src="terminal.svg"></section>' +
    (c
      ? '<div class="resume">이어서 풀기　' +
        esc(by[c.ids[c.pos]].title) +
        '　' +
        (c.pos + 1) +
        ' / ' +
        c.ids.length +
        btn('resume', '이어 풀기 →', 'link') +
        '</div>'
      : '') +
    (state.personal && !state.name
      ? '<div class="aliasTip">' +
        btn('alias', '기존 기록에 한글 아이디 연결 →', 'link') +
        '</div>'
      : '') +
    '<div class="progress"><div><b>사이트 풀이 기록</b><span>제출 ' +
    count(hist, (q) => stat(q).history.some((r) => r.result !== '해설')) +
    '개　/　현재 정답 ' +
    cleared +
    '개</span></div>' +
    bar(cleared, deck.length) +
    '<span>' +
    cleared +
    ' / ' +
    deck.length +
    '</span></div>' +
    '<div class="section"><h2>유형별 연습</h2>' +
    btn('bank', '전체 ' + deck.length + '개 보기 →', 'link') +
    '</div><div class="modes">' +
    types
      .map((t, i) =>
        btn(
          'mode:' + t,
          '<b class="ico i' +
            i +
            '">' +
            ['ϟ', '{}', '?', '↗', '▱'][i] +
            '</b><strong>' +
            t +
            '</strong><span>' +
            count(deck, (q) => q.kind === t) +
            '개　→</span>',
          'mode',
        ),
      )
      .join('') +
    '</div>' +
    '<div class="section"><h2>강의별 진도</h2><span>현재 정답 / 전체</span></div><div class="lectures">' +
    names
      .map((t, i) => {
        const items = deck.filter((q) => q.n === i + 13),
          n = done(items)
        return btn(
          'unit:' + (i + 13),
          '<b class="number">' +
            (13 + i) +
            '</b><strong>' +
            t +
            '</strong><span>복습 ' +
            count(items, (q) => stat(q).need) +
            '</span>' +
            bar(n, items.length) +
            '<span>' +
            n +
            ' / ' +
            items.length +
            '</span><b>›</b>',
          'lecture',
        )
      })
      .join('') +
    '</div><p class="fine">' +
    (state.personal
      ? '이전 대화에서 확인한 복습 항목은 정답 수에서 제외해요.'
      : '연습 공부방은 수업에 맞춘 변형 문항을 사용해요. 개인 자료는 기존 링크에서 열 수 있어요.') +
    '</p>'
}
function select(k, n, opts) {
  return (
    '<select id="' +
    k +
    '" aria-label="' +
    n +
    '"><option value="">' +
    n +
    '</option>' +
    opts
      .map(
        (o) =>
          '<option ' +
          (filter[k] === o ? 'selected' : '') +
          '>' +
          esc(o) +
          '</option>',
      )
      .join('') +
    '</select>'
  )
}
function list() {
  const notes = route === 'notes',
    card = route === 'cards'
  const f = filter
  const sub = notes
    ? [
        '미해결',
        '오답',
        '부분 정답',
        '해설만 봄',
        '해결',
        '보관함',
        '전체 기록',
      ]
    : ['미풀이', '복습 필요', '정답', '보관함']
  if (notes && !f.status) f.status = '미해결'
  const ar = notes ? [...miss(), ...deck.filter((q) => !stat(q).need)] : deck
  activeReview = ar.filter((q) => {
    const a = stat(q)
    return (
      (!card || cards(q)) &&
      (!f.unit || q.n + '강' === f.unit) &&
      (!f.kind || q.kind === f.kind) &&
      (!f.search ||
        [q.id, q.title, q.source, q.q]
          .join(' ')
          .toLowerCase()
          .includes(f.search.toLowerCase())) &&
      (!f.status ||
        ({
          미해결: a.need,
          '복습 필요': a.need,
          해결: a.solved && a.ever,
          '전체 기록': a.ever || a.history.length,
          보관함: a.saved,
        }[f.status] ??
          label(a.status) === f.status))
    )
  })
  m.innerHTML =
    '<div class="section top"><div><small>SP RECALL　/　' +
    (notes ? 'REVIEW' : card ? 'FLASHCARDS' : 'LIBRARY') +
    '</small><h1>' +
    (notes ? '오답노트' : card ? '플래시카드' : '문제은행') +
    ' <em>' +
    activeReview.length +
    '</em></h1></div><div class="buttons">' +
    (activeReview.length
      ? btn('mix', '랜덤 ' + Math.min(5, activeReview.length) + '개', 'white') +
        btn('all', '순서대로 풀기 →', 'primary')
      : '') +
    '</div></div>' +
    (notes
      ? '<p class="caption">' +
        (state.personal ? '강의 대화에서 놓친 문제도 포함합니다. ' : '') +
        '문제를 다시 맞히면 해결로 이동합니다.</p>'
      : '') +
    '<div class="filters">' +
    select(
      'unit',
      '전체 강의',
      names.map((_, i) => 13 + i + '강'),
    ) +
    (card
      ? ''
      : select('kind', '전체 유형', [...new Set(deck.map((q) => q.kind))])) +
    select('status', notes ? '기록 선택' : '전체 상태', sub) +
    '<input id="search" placeholder="주제, 번호, 출처 검색" aria-label="검색" value="' +
    esc(f.search) +
    '"></div>' +
    '<div class="rows">' +
    (activeReview
      .map(
        (q) =>
          '<article>' +
          pinButton(q) +
          '<div><small>' +
          q.n +
          '강　' +
          esc(q.kind) +
          '　' +
          q.id +
          '</small>' +
          play(q, esc(q.title)) +
          (notes && (stat(q).last?.memo || q.note)
            ? '<p>' + esc(stat(q).last?.memo || q.note) + '</p>'
            : '') +
          '</div>' +
          badge(q) +
          btn('history:' + q.id, '기록', 'link') +
          '</article>',
      )
      .join('') ||
      '<div class="empty"><p>' +
        (notes && f.status === '미해결' && !f.unit && !f.kind && !f.search
          ? '복습할 문제가 없어요. 문제를 풀면 여기에 모여요.'
          : '조건에 맞는 항목이 없어요.') +
        '</p>' +
        btn(
          notes ? 'bank' : route,
          notes ? '문제 고르기 →' : '필터 초기화',
          'link',
        ) +
        '</div>') +
    '</div>'
  for (const s of document.querySelectorAll('select'))
    s.onchange = () => {
      f[s.id] = s.value
      list()
    }
  const input = $('#search')
  input.oninput = (e) => {
    if (e.isComposing) return
    f.search = input.value
    const i = input.selectionStart
    list()
    $('#search').focus({ preventScroll: true })
    $('#search').setSelectionRange(i, i)
  }
  input.oncompositionend = () =>
    setTimeout(() => {
      if (input.isConnected) input.oninput({})
    }, 0)
}
function history(q) {
  const a = stat(q)
  modal(
    '<small>' +
      q.id +
      '　' +
      esc(q.kind) +
      '</small><h2>' +
      esc(q.title) +
      '</h2>' +
      (q.prior
        ? '<p>강의 대화　' + label(q.prior) + '<br>' + esc(q.note) + '</p>'
        : '') +
      a.history
        .slice()
        .reverse()
        .map(
          (r) =>
            '<section class="record"><b>' +
            label(r.result) +
            '</b>　' +
            new Date(r.t).toLocaleString('ko-KR') +
            '<p>' +
            esc(r.answer || '답안 없음') +
            '</p>' +
            (r.memo ? '<p>메모　' + esc(r.memo) + '</p>' : '') +
            '</section>',
        )
        .join('') +
      (!a.history.length
        ? '<p>사이트에서 제출한 기록이 없습니다.</p>'
        : '<details><summary>해설 다시 보기</summary><p>' +
          esc(q.why) +
          '</p></details>') +
      btn('one:' + q.id, '다시 풀기', 'primary'),
  )
}
function storeRun() {
  savedRun = {
    ids: queue.map((q) => q.id),
    pos,
    round: [...round],
    draft,
    choice,
    phase,
    memo: $('#memo')?.value || '',
    originView,
  }
  return saveRun(state.runKey, savedRun).catch(() =>
    toast('이어 풀기를 저장할 공간이 부족해요.'),
  )
}
function start(items, i = 0, prev = [], restored = null) {
  if (!items.length) return toast('선택한 항목이 없습니다.')
  if (restored) originView = restored.originView
  else if (['bank', 'notes', 'cards', 'home'].includes(route))
    originView = { route, filter: { ...filter }, scroll: scrollY }
  queue = items
  pos = i
  round = prev
  phase = restored?.phase === 'self' ? 'self' : 'ask'
  choice = restored?.choice ?? null
  draft = restored?.draft || ''
  go('play')
  if (restored?.memo && $('#memo')) $('#memo').value = restored.memo
  storeRun()
}
function returnList() {
  const last = originView || { route: 'home' }
  go(last.route, last.filter || {})
  scrollTo(0, last.scroll || 0)
}
function pinButton(q) {
  const on = stat(q).saved
  return (
    '<button class="star ' +
    (on ? 'on' : '') +
    '" data-go="pin:' +
    esc(q.id) +
    '" aria-label="' +
    (on ? '보관함에서 빼기' : '보관함에 추가') +
    '" aria-pressed="' +
    on +
    '">' +
    (on ? '★' : '☆') +
    '</button>'
  )
}
async function imageFor(k, el, type = 'image/jpeg') {
  try {
    if (!cache.has(k))
      cache.set(k, URL.createObjectURL(new Blob([await asset(k)], { type })))
    el.src = cache.get(k)
  } catch {
    el.alt =
      '자료를 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 열어 주세요.'
  }
}
function pictures(items) {
  return (items || [])
    .map(
      (id) =>
        '<button class="pic" data-go="zoom:' +
        id +
        '"><img alt="원본 불러오는 중" data-img="' +
        id +
        '"><span>원문 확대 ↗</span></button>',
    )
    .join('')
}
function readable(text) {
  let mode = '',
    part = [],
    blocks = []
  function flush() {
    const t = esc(part.join('\n').trim())
    part = []
    if (!t) return
    if (mode === '@@') blocks.push('<pre><code>' + t + '</code></pre>')
    else if (mode === '##')
      blocks.push(
        '<table>' +
          t
            .split('\n')
            .map(
              (row, i) =>
                '<tr>' +
                row
                  .split('|')
                  .map((cell) =>
                    i ? '<td>' + cell + '</td>' : '<th>' + cell + '</th>',
                  )
                  .join('') +
                '</tr>',
            )
            .join('') +
          '</table>',
      )
    else blocks.push('<p>' + t + '</p>')
  }
  for (const line of text.split('\n')) {
    if (['@@', '##'].includes(line)) {
      flush()
      mode = mode ? '' : line
    } else part.push(line)
  }
  flush()
  return blocks.join('')
}
function exercise() {
  const q = queue[pos],
    a = stat(q),
    ask = phase === 'ask',
    self = phase === 'self',
    answered = phase === 'graded'
  const show = q.opts || cards(q),
    r = round.at(-1)
  m.innerHTML =
    '<div class="path">' +
    btn(
      'return',
      originView?.route && originView.route !== 'home' ? '‹ 목록' : '‹ 홈',
      'link',
    ) +
    bar(pos + Number(answered), queue.length) +
    '<b>' +
    (pos + 1) +
    ' / ' +
    queue.length +
    '</b>' +
    pinButton(q) +
    '</div>' +
    '<section class="sheet ' +
    (cards(q) ? 'card' : '') +
    '"><div class="meta"><span class="scale">' +
    btn('smaller', 'A−') +
    btn('bigger', 'A+') +
    '</span>' +
    q.n +
    '강　' +
    esc(q.kind) +
    '　' +
    q.id +
    '</div><div class="reading" lang="en">' +
    readable(q.q) +
    '</div>' +
    (q.imgs?.length
      ? '<details class="original"><summary>원본 페이지 대조</summary>' +
        pictures(q.imgs) +
        '</details>'
      : '') +
    (q.opts
      ? '<div class="opts">' +
        q.opts
          .map((t, i) =>
            btn(
              'pick:' + i,
              '<b>' + 'ABCD'[i] + '</b>' + esc(t),
              ask
                ? choice === i
                  ? 'chosen'
                  : ''
                : i === q.ans
                  ? 'yes'
                  : r?.result === '오답' && choice === i
                    ? 'no'
                    : '',
            ),
          )
          .join('') +
        '</div>'
      : '') +
    (ask && !show
      ? '<textarea maxlength="6000" id="answer" placeholder="영어나 한국어로 답안을 적어 보세요. 손으로 풀었다면 핵심 결론을 적어도 돼요." aria-label="답안"></textarea>'
      : '') +
    (ask
      ? '<div class="buttons">' +
        btn(
          'submit',
          cards(q)
            ? '카드 뒤집기 ↻'
            : q.opts
              ? '채점하기'
              : '답안 제출 후 비교',
          'primary',
        ) +
        (!cards(q) ? btn('reveal', '모르겠어요', 'white') : '') +
        '</div>'
      : '<div class="feedback" id="feedback"><h3>' +
        (answered
          ? label(r.result)
          : cards(q)
            ? '카드 뒷면'
            : '내 답과 비교하기') +
        '</h3>' +
        (draft && !q.opts ? '<p>내 답　' + esc(draft) + '</p>' : '') +
        (q.opts
          ? '<b>정답　' + 'ABCD'[q.ans] + '. ' + esc(q.opts[q.ans]) + '</b>'
          : '') +
        '<p>' +
        esc(q.why) +
        '</p><details><summary>출처와 원문 위치</summary><p>' +
        esc(q.source) +
        '<br>94번 강의 합본 ' +
        esc(q.pages) +
        '쪽</p><p>' +
        esc(q.basis) +
        '</p>' +
        (q.basisPage
          ? btn('sources', '출제 근거 ' + q.basisPage + '쪽 PDF ↓', 'link')
          : '') +
        pictures(q.official) +
        '</details>' +
        (self
          ? '<input id="memo" aria-label="복습 메모" maxlength="300" placeholder="놓친 조건이나 복습 메모 (선택)"><div class="buttons">' +
            btn('grade:오답', cards(q) ? '다시 보기' : '오답', 'white red') +
            btn('grade:부분', cards(q) ? '헷갈림' : '부분 정답', 'white') +
            btn('grade:정답', cards(q) ? '기억했어요' : '정답', 'primary') +
            '</div>'
          : '<div class="buttons">' +
            btn(
              'next',
              pos + 1 === queue.length ? '결과 보기 →' : '다음 문제 →',
              'primary',
            ) +
            btn('history:' + q.id, '풀이 기록', 'link') +
            '</div>') +
        '</div>') +
    '</section>'
  for (const el of document.querySelectorAll('[data-img]')) {
    const section = el.closest('details')
    if (section)
      section.addEventListener('toggle', () => {
        if (section.open && !el.src) imageFor(el.dataset.img, el)
      })
    else imageFor(el.dataset.img, el)
  }
  if ($('#answer')) {
    $('#answer').value = draft
    $('#answer').oninput = (e) => {
      draft = e.target.value
      storeRun()
    }
  }
  if ($('#memo')) $('#memo').oninput = storeRun
  if (!ask) $('#feedback').scrollIntoView({ block: 'start' })
}
async function grade(result) {
  if (busy || phase === 'graded') return
  busy = true
  const q = queue[pos]
  try {
    await save({
      type: 'attempt',
      id: q.id,
      result,
      answer: draft,
      memo: $('#memo')?.value || '',
    })
    round.push({ id: q.id, result })
    phase = 'graded'
    update()
    exercise()
    if (pos + 1 === queue.length) {
      savedRun = null
      await saveRun(state.runKey, null)
    } else {
      savedRun = {
        ids: queue.map((q) => q.id),
        pos: pos + 1,
        round: [...round],
        originView,
      }
      await saveRun(state.runKey, savedRun)
    }
  } catch {
    toast('기록을 저장하지 못했어요. 저장 공간을 확인하세요.')
  } finally {
    busy = false
  }
}
function finish() {
  const bad = round.filter((x) => x.result !== '정답')
  m.innerHTML =
    '<section class="sheet"><small>SESSION REPORT</small><h1>이번 연습을 마쳤어요.</h1><p>' +
    marks
      .map((x) => label(x) + ' ' + count(round, (r) => r.result === x))
      .join('　') +
    '</p><div class="buttons">' +
    (bad.length
      ? btn('again', '다시 풀기 ' + bad.length + '개', 'primary')
      : '') +
    btn('notes', '오답노트', 'white') +
    (originView?.route && originView.route !== 'home'
      ? btn('return', '목록으로', 'link')
      : btn('home', '홈으로', 'link')) +
    '</div></section><div class="rows">' +
    round
      .map(
        (r) =>
          '<article><div>' +
          play(by[r.id], esc(by[r.id].title)) +
          '</div>' +
          badge(by[r.id]) +
          btn('history:' + r.id, '기록', 'link') +
          '</article>',
      )
      .join('') +
    '</div>'
}
function account() {
  const personal = state.personal
  modal(
    '<small>' +
      (personal ? '개인 공부방' : '연습 공부방') +
      '</small><h2>아이디와 동기화</h2><p id="cloudtext">' +
      esc(state.status) +
      '</p>' +
      '<p>' +
      (personal
        ? '기존 개인 자료가 연결됐어요. 다른 기기에서는 개인 링크나 QR로 연결하세요.'
        : '다른 기기에서도 같은 아이디를 입력하면 풀이와 별표를 불러와요. 아이디를 아는 사람은 이 기록을 열 수 있어요.') +
      '</p>' +
      '<div class="buttons">' +
      btn('sync', '지금 동기화', 'primary') +
      btn('showid', '아이디 확인', 'white') +
      (personal
        ? btn(
            'alias',
            state.name ? '한글 아이디 변경' : '한글 아이디 설정',
            'white',
          )
        : '') +
      '</div><p id="privateid"></p><label><input id="remember" type="checkbox" ' +
      (localStorage['sp-access'] === accessToken ? 'checked' : '') +
      '> 이 기기에서 로그인 유지</label><hr>' +
      '<div class="buttons">' +
      btn('qr', '다른 기기용 QR', 'white') +
      btn('copy', '로그인 링크 복사', 'white') +
      '</div><div id="qr"></div>' +
      '<hr><p class="caption">제출한 답안, 복습 메모와 별표만 동기화해요. 쓰던 답과 이어 풀기 위치는 이 기기에 남아요. 공개 Nostr 릴레이에 암호문을 보내며 공개키와 저장 시각은 보입니다. 장기 보관이 필요하면 백업하세요.</p><div class="buttons">' +
      btn('backup', '암호화 백업', 'link') +
      btn('import', '기록 복원', 'link') +
      btn('lock', '로그아웃', 'link') +
      '</div><input hidden type="file" id="file" accept=".json">',
  )
  $('#remember').onchange = (e) => {
    if (e.target.checked) localStorage['sp-access'] = accessToken
    else localStorage.removeItem('sp-access')
  }
  $('#file').onchange = async (e) => {
    try {
      await restore(e.target.files[0])
      pop.close()
      go('notes')
      toast('기록을 복원했어요.')
    } catch {
      toast('이 공부방의 백업인지 확인하세요.')
    }
  }
}
function privateLink() {
  return (
    location.origin + location.pathname + '#' + encodeURIComponent(accessToken)
  )
}
async function showQR() {
  const target = $('#qr')
  target.innerHTML =
    '<p>이 QR로 바로 로그인할 수 있어요. 본인 기기에서만 사용하세요.</p><canvas aria-label="로그인 QR"></canvas>'
  const { default: QR } = await import('./qr.js')
  await QR.toCanvas(target.querySelector('canvas'), privateLink(), {
    width: 260,
    margin: 4,
  })
}

function download(data, mime, name) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([data], { type: mime }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
function shuffle(items) {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
async function handle(act) {
  const [a, id] = act.split(':'),
    q = by[id],
    cur = queue[pos]
  if (!deck.length) {
    if (a === 'signin' || a === 'signup') {
      const keep = $('input[type=checkbox]')?.checked
      welcome(a === 'signup', $('#idText')?.value || '')
      $('input[type=checkbox]').checked = !!keep
    }
    return
  }
  if (a === 'alias') return aliasForm()
  if (a === 'later') {
    localStorage['sp-skipped'] = '1'
    pop.close()
    return
  }
  if (a === 'return') return returnList()
  if (['bank', 'home', 'cards', 'notes'].includes(a)) return go(a)
  if (a === 'close') {
    pop.close()
    if (route === 'play' && phase !== 'ask')
      $('#feedback').scrollIntoView({ block: 'start' })
    return
  }
  if (a === 'bigger' || a === 'smaller') {
    localStorage['sp-size'] = Math.min(
      29,
      Math.max(
        16,
        Number(localStorage['sp-size'] || 19) + (a === 'bigger' ? 2 : -2),
      ),
    )
    setSize()
    return
  }
  if (a === 'account') return account()
  if (a === 'showid') {
    const shown = $('#privateid').textContent.length > 0
    $('#privateid').textContent = shown ? '' : keyText
    $('[data-go=showid]').textContent = shown ? '아이디 확인' : '아이디 숨기기'
    return
  }
  if (a === 'sync') {
    await sync()
    return
  }
  if (a === 'lock') {
    if (route === 'play' && phase !== 'graded') await storeRun()
    sessionStorage.removeItem('sp-access')
    localStorage.removeItem('sp-access')
    location.reload()
    return
  }
  if (a === 'copy') {
    await navigator.clipboard.writeText(privateLink())
    $('#qr').textContent = '로그인 링크를 복사했어요.'
    $('[data-go=qr]').textContent = '다른 기기용 QR'
    return
  }
  if (a === 'qr') {
    if ($('#qr canvas')) {
      $('#qr').replaceChildren()
      $('[data-go=qr]').textContent = '다른 기기용 QR'
      return
    }
    await showQR()
    $('[data-go=qr]').textContent = 'QR 숨기기'
    return
  }
  if (a === 'backup')
    return download(await backup(), 'application/json', 'sp-recall-backup.json')
  if (a === 'import') return $('#file').click()
  if (a === 'sources')
    return download(
      await asset('notes'),
      'application/pdf',
      state.personal ? 'SP_출제근거.pdf' : 'SP_연습문제_출제근거.pdf',
    )
  if (a === 'pin') {
    await save({ type: 'pin', id, value: !stat(q).saved })
    update()
    if (route === 'play') $('.path .star').outerHTML = pinButton(q)
    else render()
  }
  if (a === 'history') return history(q)
  if (a === 'zoom') {
    if (cache.has(id)) {
      modal(
        '<div class="zoom"><img src="' +
          cache.get(id) +
          '" alt="원본 확대"></div>',
      )
      $('.zoom img').onclick = (e) => e.target.classList.toggle('big')
    }
    return
  }
  if (a === 'mode')
    return id === '플래시카드' ? go('cards') : go('bank', { kind: id })
  if (a === 'unit') return go('bank', { unit: id + '강' })
  if (a === 'one') return start([q])
  if (a === 'resume') {
    const d = resume()
    if (d)
      return start(
        d.ids.map((i) => by[i]),
        d.pos,
        d.round,
        d,
      )
  }
  if (a === 'review') return start(miss())
  if (a === 'quick')
    return start(shuffle(deck.filter((x) => x.opts)).slice(0, 5))
  if (a === 'all') return start(activeReview)
  if (a === 'mix') return start(shuffle(activeReview).slice(0, 5))
  if (a === 'again')
    return start(round.filter((x) => x.result !== '정답').map((r) => by[r.id]))
  if (route !== 'play') return
  if (phase === 'ask') {
    if (a === 'pick') {
      choice = +id
      storeRun()
      document
        .querySelectorAll('.opts button')
        .forEach((el, i) => el.classList.toggle('chosen', choice === i))
    }
    if (a === 'submit') {
      if (cur.opts) {
        if (choice === null) return toast('보기를 선택하세요.')
        draft = cur.opts[choice]
        return grade(choice === cur.ans ? '정답' : '오답')
      }
      draft = $('#answer')?.value.trim() || ''
      if (!cards(cur) && !draft)
        return toast('답안을 적거나 모르겠어요를 눌러 주세요.')
      phase = 'self'
      exercise()
      storeRun()
    }
    if (a === 'reveal') {
      choice = null
      draft = $('#answer')?.value.trim() || ''
      return grade('해설')
    }
  } else if (a === 'grade' && phase === 'self' && marks.includes(id))
    return grade(id)
  else if (a === 'next' && phase === 'graded') {
    if (pos + 1 < queue.length) return start(queue, pos + 1, round)
    go('end')
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-go]')
  if (!b || busy) return
  handle(b.dataset.go).catch(() =>
    toast('처리하지 못했어요. 연결과 브라우저 권한을 확인해 주세요.'),
  )
})
addEventListener('cloud', () => {
  if (!deck.length) return
  if ($('#cloudtext')) $('#cloudtext').textContent = state.status
  header()
  update()
  const n = all().length
  if (n === previousCount) return
  previousCount = n
  if (route === 'play' && $('.path .star'))
    $('.path .star').outerHTML = pinButton(queue[pos])
  if (route === 'home') home()
  else if (
    ['bank', 'notes', 'cards'].includes(route) &&
    !document.activeElement.matches('input,select,textarea')
  )
    list()
})
function setSize() {
  document.documentElement.style.setProperty(
    '--reading',
    (Number(localStorage['sp-size']) || 19) + 'px',
  )
}
setSize()
let fragment = ''
try {
  fragment = decodeURIComponent(location.hash.slice(1))
} catch {}
if (location.hash) window.history.replaceState(null, '', location.pathname)
openingAlias = fragment.startsWith('setup=')
const initial =
  (openingAlias ? fragment.slice(6) : fragment) ||
  sessionStorage['sp-access'] ||
  localStorage['sp-access']
if (initial)
  enter(initial, localStorage['sp-access'] === initial, false, !!fragment)
else welcome()
