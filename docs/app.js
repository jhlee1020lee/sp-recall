import {
  mixName,
  mixKinds,
  eligible,
  balanced,
  shuffle,
} from './exam-mix.js?v=1'
import { studyLog, retrySelection } from './study-log.js?v=4'
import {
  requestGrade,
  validGrade,
  modelName,
  withReviews,
  aiMark,
} from './grader.js?v=2'
import {
  unlock,
  identity,
  asset,
  all,
  save,
  backup,
  restore,
  sync,
  state,
  saveRun,
  readRun,
  bindAlias,
} from './store.js?v=12'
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
  'HTTP와 웹 서버',
  '병렬 처리와 서버',
  '스레드',
  '경쟁과 동기화',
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
  unknown:
    '등록된 개인 아이디가 아니에요. 처음이라면 PC에서 개인용 바로가기를 열고 한글 아이디를 등록하세요.',
  retired:
    '이 아이디는 이전 기록만 내려받을 수 있어요. 문제를 풀려면 개인 아이디로 로그인하세요.',
  taken: '이미 등록된 아이디예요. 본인 아이디라면 로그인하세요.',
  reserved: '다른 아이디를 사용해 주세요.',
  linkError: '개인방 연결을 확인하지 못했어요. 잠시 후 다시 로그인하세요.',
  linkPending:
    '일부 서버에만 등록됐을 수 있어요. 같은 아이디로 모든 기기에서 사용을 다시 눌러 주세요.',
  conflict:
    '아이디 정보가 겹쳐요. 기존 개인 링크로 접속해서 다른 아이디를 등록하세요.',
  unreachable:
    '동기화 서버에 연결할 수 없어요. 네트워크를 확인하고 다시 시도하세요.',
  fetch: '자료를 불러오지 못했어요. 연결을 확인한 뒤 다시 시도하세요.',
  session: '창을 새로고침한 뒤 다시 시도하세요.',
}
function welcome(value = '', reason = '') {
  m.innerHTML =
    '<section class="gate"><div class="splash"><img src="terminal.svg" alt=""><div class="kicker">SYSTEM PROGRAMMING</div><h2>기말 기출부터<br>서술형 AI 채점까지</h2><p>13~21강　/　실전 140문제</p></div>' +
    '<div class="auth"><h1>개인 공부방 로그인</h1><p>등록한 한글 아이디로 PC와 휴대폰에서 이어서 풀 수 있어요.</p>' +
    '<form><label for="idText">아이디</label><div class="inputwrap"><input id="idText" name="studyID" type="text" aria-label="아이디" placeholder="한글, 영문, 숫자 사용 가능" maxlength="128" required autocomplete="off" autocapitalize="none" spellcheck="false" value="' +
    esc(value) +
    '"></div>' +
    '<label class="check"><input type="checkbox"> 이 기기에 아이디 기억하기</label><p role="alert" class="alert">' +
    esc(errors[reason] || reason) +
    '</p>' +
    '<button class="primary">로그인 →</button></form>' +
    (reason === 'retired'
      ? btn('archive', '이전 풀이 기록 다운로드', 'white archive')
      : '') +
    '<p class="warning">처음이라면 PC에서 개인용 바로가기를 열고 한글 아이디를 등록하세요. 아이디를 아는 사람도 자료와 유료 채점을 사용할 수 있으니 공유하지 마세요.</p></div></section>'
  $('#idText').oninput = () => {
    $('.alert').textContent = ''
    $('.archive')?.remove()
  }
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
    enter(id, keep)
  }
}
let accessToken,
  openingAlias = false
async function enter(secret, keep = false, fromLink = false) {
  if (busy) return
  busy = true
  if ($('form')) {
    const button = $('form .primary')
    document
      .querySelectorAll('.gate button')
      .forEach((b) => (b.disabled = true))
    button.disabled = true
    button.textContent = '공부방 확인 중…'
    $('#idText').readOnly = true
    $('input[type=checkbox]').disabled = true
  } else m.innerHTML = '<p class="wait">공부방을 여는 중…</p>'
  try {
    deck = await unlock(secret)
    try {
      const list = JSON.parse(new TextDecoder().decode(await asset('finals')))
      if (['A','B'].every(k => list.filter(q => q.paper === k).length === 21))
        finals = list
    } catch { finals = [] }
    by = Object.fromEntries([...deck, ...finals].map((q) => [q.id, q]))
    keyText = state.name || state.legacy
    accessToken = state.legacy
    sessionStorage['sp-access'] = accessToken
    if (keep) localStorage['sp-access'] = accessToken
    else if (localStorage['sp-access'] !== accessToken)
      localStorage.removeItem('sp-access')
    savedRun = await readRun(state.runKey)
    header()
    const paper = new URLSearchParams(location.search).get('paper')
    if (paper && paperItems(paper).length) go('paper', {paper})
    else go('home')
    if (state.missing) toast('읽지 못한 기록이 있습니다. 백업을 확인하세요.')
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
    welcome(
      fromLink || secret.length > 32 || msg === 'retired' ? '' : secret,
      msg,
    )
    $('input[type=checkbox]').checked = keep
  } finally {
    busy = false
  }
}
function aliasForm() {
  const linked = state.mobile && state.name
  modal(
    '<small>개인 공부방</small><h2>모든 기기에서 아이디로 로그인</h2><p>' +
      (linked
        ? '이 아이디는 새 기기에서도 바로 쓸 수 있어요. 다른 아이디를 추가해도 이전에 등록한 아이디는 계속 유효해요.'
        : state.name
          ? '이 브라우저에서 쓰던 아이디를 그대로 등록할 수 있어요.'
          : '기출 원문과 오답 기록을 열 한글 아이디를 정하세요.') +
      ' 폰에서 사이트를 열고 같은 아이디로 로그인하면 돼요.</p>' +
      '<form id="alias"><label for="nickname">개인 아이디</label><div class="name-row"><input type="text" id="nickname" required maxlength="32" aria-label="한글 아이디" placeholder="한글, 영문, 숫자 사용 가능" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false"><button type="button" class="link" id="suggest">아이디 추천</button></div>' +
      '<p class="alias-warning"><b>이 아이디가 비밀번호 역할을 해요.</b> 아이디를 알거나 맞힌 사람도 원문을 보고 기록을 바꿀 수 있어요. 실명과 짧은 닉네임은 피하세요. 등록하면 암호화한 접속 정보가 공개 동기화 서버에 저장돼요. 이전 사본은 남을 수 있어요.</p>' +
      '<p class="alert" role="alert"></p><button class="primary" type="submit">모든 기기에서 사용</button>' +
      (!linked
        ? '<button id="onlyHere" type="submit" class="white">이 브라우저에서만 사용</button>'
        : '') +
      '</form>' +
      btn('later', '지금은 건너뛰기', 'link'),
  )
  const form = $('#alias'),
    input = $('#nickname')
  input.value = state.name || ''
  $('#suggest').onclick = () => {
    const rnd = crypto.getRandomValues(new Uint32Array(9))
    input.value = Array.from(rnd, (n) =>
      String.fromCharCode(0xac00 + (n % 11172)),
    ).join('')
    input.focus()
  }
  form.onsubmit = async (e) => {
    e.preventDefault()
    const submit = e.submitter || form.querySelector('.primary')
    if (submit.disabled) return
    const portable = submit.id !== 'onlyHere'
    const text = submit.textContent
    form.querySelectorAll('button').forEach((b) => (b.disabled = true))
    input.readOnly = true
    form.querySelector('.alert').textContent = ''
    submit.textContent = '등록 확인 중…'
    try {
      keyText = await bindAlias(input.value, portable)
      if (pop.open && form.isConnected) pop.close()
      if (route === 'home') home()
      toast(
        state.mobile
          ? '등록 완료! 폰에서도 같은 아이디로 로그인하세요.'
          : '이 브라우저에만 아이디를 저장했어요.',
      )
      sync()
    } catch (err) {
      form.querySelector('.alert').textContent =
        err.message === 'taken'
          ? '이미 쓰는 아이디예요. 다른 아이디를 입력하세요.'
          : errors[err.message] ||
            '등록을 확인하지 못했어요. 같은 아이디로 다시 시도하세요.'
    } finally {
      input.readOnly = false
      form.querySelectorAll('button').forEach((b) => (b.disabled = false))
      submit.textContent = text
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
    Object.values(by).map((q) => [
      q.id,
      { history: [], status: q.prior, ever: !!q.prior, saved: false },
    ]),
  )
  const items = withReviews(all())
  for (const r of items) {
    const a = view[r.id]
    if (!a || r.type === 'profile') continue
    if (r.type === 'pin') a.saved = r.value
    else if (r.type === 'known') a.known = r.value
    else if (marks.includes(r.result)) {
      a.history.push(r)
      if (r.result !== '해설' || !a.answered) a.status = r.result
      if (r.result !== '해설') a.answered = true
      if (r.result !== '정답') a.ever = true
    }
  }
  const revisions = new Map(
    items.filter((r) => r.firstAI).map((r) => [r.uid, r]),
  )
  for (const slot of round) {
    const record = revisions.get(slot.uid)
    if (record)
      Object.assign(slot, {
        result: record.result,
        ai: record.ai,
        firstAI: record.firstAI,
      })
  }
  const retry = retrySelection(items)
  for (const [id, a] of Object.entries(view)) {
    if (a.known) a.status = '정답'
    a.retry = !a.known && retry.has(id)
    a.unresolved = !!a.status && a.status !== '정답'
    a.need = a.retry || a.unresolved
    a.solved = a.status === '정답'
    a.last = a.history.at(-1)
  }
}
const stat = (q) => view[q.id]
const available = (q) => !stat(q).known
const examPool = () => deck.filter((q) => eligible(q) && available(q))
const lectureCount = (items) => new Set(items.map((q) => q.n)).size
const undoKnown = (q) => btn('unmark:' + q.id, '정답 처리 취소', 'unmark')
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
  (stat(q).known ? '정답 처리' : stat(q).solved && stat(q).ever ? '해결' : label(stat(q).status)) +
  '</span>'
function retryButton(q) {
  if (!available(q)) return undoKnown(q)
  const on = stat(q).retry
  return (
    '<button type="button" class="retry" data-go="retry:' +
    esc(q.id) +
    '" aria-pressed="' +
    on +
    '">' +
    (on ? '다시 풀기 취소' : '다시 풀어보기') +
    '</button>'
  )
}
function refreshRetryButtons() {
  document.querySelectorAll('button.retry').forEach((button) => {
    const q = by[button.dataset.go.slice(6)]
    if (q && button.getAttribute('aria-pressed') !== String(stat(q).retry)) {
      const notice = button.closest('.feedback')?.querySelector('.retry-notice')
      if (notice) notice.textContent = ''
      button.outerHTML = retryButton(q)
    }
  })
}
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
  else if (route === 'paper') paperBoard()
  else if (route === 'play') exercise()
  else if (route === 'end') finish()
  else list()
}
function resume() {
  try {
    const data = savedRun
    if (data?.ids?.every((i) => by[i]) && data.pos < data.ids.length) {
      const opts = data.originView?.filter
      if (opts?.part && !partitions().includes(opts.part)) delete opts.part
      const pos = data.ids.findIndex((id, i) => i >= data.pos && available(by[id]))
      if (pos < 0) return
      if (pos === data.pos) return data
      return { ...data, pos, choice: null, phase: 'ask', draft: '', memo: '' }
    }
  } catch {}
}
const years = ['2025-2', '2025-1', '2024-2']
function paperLabel(q) {
  if (!q.exam) return ''
  const num = q.source.match(/Q\d+(?:\([^)]*\))?/)?.[0] ?? ''
  const detail = q.points + '점'
  return (
    '　<span class="paper-num">' +
    esc(q.exam + ' ' + num + ' ' + detail) +
    '</span>'
  )
}
const variants = () => deck.filter((q) => q.anchor)
const partitions = () => [
  mixName,
  '보강 문제',
  '약점 변형',
  '기출 연결',
  ...years,
  '외부 심화',
  '18강 연결',
]
function inPart(q, key) {
  if (!key) return true
  if (key === mixName) return eligible(q)
  if (key === '보강 문제') return q.added
  if (key === '약점 변형') return !!q.anchor
  if (key === '기출 연결') return !!q.exam
  return q.exam === key || q.extension === key
}
function priority(q) {
  return stat(q).solved ? 2 : stat(q).need ? 0 : 1
}
const quickPool = () => deck.filter((q) => q.opts && !q.extension && available(q))
function onePerLecture() {
  const questions = quickPool()
  return names
    .map((_, i) => {
      const pool = shuffle(
        questions.filter((q) => q.n === i + 13),
      )
      return pool.sort(
        (a, b) =>
          priority(a) - priority(b) ||
          (stat(a).last?.t || 0) - (stat(b).last?.t || 0),
      )[0]
    })
    .filter(Boolean)
}
function drills() {
  const paired = variants()
  const added = deck.filter((q) => q.added)
  const chosen = paired.length ? paired : added
  const quickSize = lectureCount(quickPool())
  const steps = years
    .map((y) => {
      const group = deck.filter((q) => q.exam === y)
      return btn(
        'part:' + y,
        '<b>' + y + '</b> ' + done(group) + ' / ' + group.length + '　›',
        'past-paper',
      )
    })
    .join('')
  return (
    '<section class="drill"><div class="drill-title"><h2>시험 전 점검</h2>' +
    btn('part:보강 문제', '보강 ' + added.length + '개 ›', 'link') +
    '</div>' +
    '<div class="drill-body"><div><strong>' +
    (paired.length ? '약점 변형' : '새로운 조건으로 연습') +
    '</strong><span>정답 ' +
    done(chosen) +
    ' / ' +
    chosen.length +
    '</span><p>' +
    (paired.length
      ? '이전에 놓친 문제의 조건을 바꿨어요. 기존 문제와 따로 채점해요.'
      : '기출과 외부 시험의 조건을 바꿔 연습하고, 강의에서 놓치기 쉬운 부분을 확인해요.') +
    '</p><div class="buttons">' +
    (chosen.some(available)
      ? btn(
          'target',
          done(chosen) === chosen.length
            ? '다시 도전하기 →'
            : '남은 ' + (chosen.length - done(chosen)) + '개 풀기 →',
          'primary',
        )
      : btn('known', '정답 처리 관리', 'link')) +
    (paired.length ? btn('part:약점 변형', '목록', 'link') : '') +
    '</div></div>' +
    '<div><strong>강의별 한 문제</strong><span>객관식</span><p>각 강의에서 복습할 문제와 아직 풀지 않은 문제를 먼저 골라요.</p><div class="buttons">' +
    (quickSize
      ? btn('quick', '객관식 ' + quickSize + '개 풀기', 'white')
      : '출제할 문제가 없어요.') +
    '</div>' +
    '</div></div>' +
    '<div class="papers"><b>' +
    '교수 기출' +
    '</b>' +
    steps +
    '</div></section>'
  )
}
const seen = (q) => stat(q).history.length
function examHero() {
  const total = deck.filter(eligible)
  if (!total.length) return ''
  const pool = total.filter(available)
  const size = lectureCount(pool)
  if (!size)
    return '<section class="hero"><div><h2>실전 문제를 모두 정답 처리했어요.</h2>' +
      btn('known', '정답 처리 관리', 'white') + '</div></section>'
  const types = mixKinds
    .map((kind) => {
      const total = count(pool, (q) => q.kind === kind)
      return total ? '<span>' + kind + ' <b>' + total + '</b></span>' : ''
    })
    .join('')
  return (
    '<section class="hero"><div><span class="eyebrow">직접 풀이 ' +
    count(total, (q) => stat(q).answered) +
    ' / ' +
    total.length +
    (pool.length < total.length ? '　/　정답 처리 ' + (total.length - pool.length) + '개 제외' : '') +
    '</span>' +
    '<h2>전 범위 실전 랜덤</h2><div class="mix-types">' +
    types +
    '</div><p>각 강의에서 한 문제씩 뽑아요. 덜 본 문제부터 무작위로 나와요.</p>' +
    '<div class="buttons">' +
    btn('exam:round', size + '문제 시작 →', 'primary') +
    btn('exam:full', '전체 ' + pool.length + '개 섞기', 'white') +
    btn('part:' + mixName, '목록 보기', 'link') +
    '</div></div><img alt="" src="terminal.svg"></section>'
  )
}
let finals = []
const paperItems = (id) => finals.filter((q) => q.paper === id)
const touched = (q) => stat(q).known || stat(q).history.length > 0
const draftKey = (q) => state.runKey + ':' + q.id
function paperInfo(id) {
  const items = paperItems(id)
  const remaining = items.filter((q) => !touched(q))
  const review = items.filter((q) => stat(q).need)
  let score = 0, possible = 0, partial = false
  for (const q of items) {
    const r = stat(q).history.findLast((h) => h.result !== '해설')
    if (!r) continue
    possible += q.points
    if (!r.ai && r.result === '부분') partial = true
    score += q.points * (r.ai ? r.ai.score / 100 : r.result === '정답' ? 1 : r.result === '부분' ? .5 : 0)
  }
  const attempted = count(items, q => stat(q).answered)
  const processed = items.length - remaining.length
  return {items, remaining, review, attempted, processed, score: +score.toFixed(2), possible, partial}
}
function paperButtons(id, detail = false) {
  const {items,remaining,review,attempted,processed,score,possible,partial} = paperInfo(id)
  const label = remaining.length ? (processed ? '이어 풀기' : '시작') : '결과 보기'
  return '<section class="final-tile"><div class="final-title"><strong>기말 실전 ' + id + '형</strong><span>5문제 / 100점</span></div>' +
    bar(processed, items.length) +
    '<div class="final-stat">진행 ' + processed + '/21　직접 풀이 ' + attempted + '　복습 ' + review.length + '</div>' +
    (possible ? '<div class="final-stat">최근 답안 기준 ' + score + ' / ' + possible + '점' + (partial ? ' (자가 부분 정답 50% 반영)' : '') + '</div>' : '') +
    '<div class="buttons">' +
    (remaining.length || !detail ? btn((remaining.length ? 'take:' : 'paper:') + id, id + '형 ' + label + ' →', 'primary') : '') +
    (detail ? (review.length ? btn('redo:' + id, '복습 ' + review.length + '개', 'white') : '') +
      (items.some(available) && !remaining.length ? btn('retake:' + id, '다시 풀기', 'white') : '') +
      logButton() : (remaining.length ? btn('paper:' + id, '문항 목록', 'link') : '')) +
    '</div></section>'
}
function finalsHome() {
  return finals.length ? '<div class="final-pair">' + paperButtons('A') + paperButtons('B') + '</div>' :
    '<p>실전 두 회를 불러오지 못했어요. ' + btn('reload-finals', '다시 불러오기', 'link') + '</p>'
}
function paperBoard() {
  const id = filter.paper
  const {items,remaining} = paperInfo(id)
  m.innerHTML = '<div class="final-board">' + btn('home','‹ 홈으로','link') + paperButtons(id,true) +
    '<p class="caption">소문항을 누르면 그 문제만 풀 수 있어요. 해설만 보거나 정답 처리한 문제는 직접 풀이 점수에 넣지 않아요. 복습에는 오답, 부분 정답, 해설만 본 문제와 다시 풀기로 고른 문제가 들어가요.</p>' +
    [1,2,3,4,5].map(n => '<section class="final-group"><h3>문제 ' + n + '　20점</h3>' +
      items.filter(q => q.group === n).map(q => {
        const s = stat(q)
        return '<div class="final-row"><div>' +
          btn('one:' + q.id, esc(q.title), 'final-open') +
          '<div class="caption">' + q.points + '점　' + badge(q) + (s.retry ? '　다시 풀기' : '') + (s.saved ? '　★' : '') + '</div></div>' +
          (s.known ? undoKnown(q) : s.history.length ? btn('history:' + q.id, '기록', 'link') : '') + '</div>'
      }).join('') + '</section>').join('') +
    (id === 'A' && !remaining.length ? btn('paper:B','B형으로 →','primary') : '') + '</div>'
}
async function openFinal(items, i = 0, previous = []) {
  while (i < items.length && !available(items[i])) i++
  if (i >= items.length) return go('paper', {paper: items[0].paper})
  const q = items[i]
  const restored = await readRun(draftKey(q))
  const origin = {route:'paper',filter:{paper:q.paper},scroll:route === 'paper' ? scrollY : 0}
  start(items, i, previous, { ...restored, originView:origin })
}

function home() {
  const wrong = miss(),
    known = count(deck, (q) => stat(q).known),
    chosenCount = count(wrong, (q) => stat(q).retry),
    cleared = done(deck),
    c = resume()
  const hist = deck.filter((q) => stat(q).history.length)
  const types = [
    '짧은 퀴즈',
    '교수 기출',
    '기출형 예상',
    '외부 변형',
    '플래시카드',
  ]
  m.innerHTML =
    '<div class="section top"><div><small>' +
    '개인 공부방' +
    '　/　13~21강</small><h1>기말고사 복습</h1></div>' +
    btn('sources', '출제 근거 ↗', 'link') +
    '</div>' +
    finalsHome() +
    examHero() +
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
    (state.personal && !state.mobile
      ? '<div class="aliasTip">' +
        btn(
          'alias',
          state.name
            ? '이 아이디로 폰에서도 로그인하기 →'
            : '개인방에 한글 아이디 등록하기 →',
          'link',
        ) +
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
    (known ? btn('known', '정답 처리 ' + known + '개 관리 ›', 'link known-link') : '') +
    '<section class="export-line"><div><b>ChatGPT로 복습하기</b><p>이 기기에 모인 답안, 채점 결과, 재풀이 기록과 메모를 한 파일로 받아요.</p></div>' +
    logButton() +
    '</section>' +
    '<div class="review-line"><strong>다시 볼 문제 <em>' +
    wrong.length +
    '</em>개</strong>' +
    '<div class="buttons">' +
    (chosenCount
      ? btn('selected', '다시 풀어보기 ' + chosenCount + '개', 'link')
      : '') +
    (wrong.length ? btn('review', '전체 복습 시작 →', 'link') : '') +
    btn('notes', '오답노트', 'white') +
    '</div></div>' +
    drills() +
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
    '이전 대화에서 확인한 복습 항목은 정답 수에서 제외해요.' +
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
        '복습 필요',
        '다시 풀어보기',
        '미해결',
        '오답',
        '부분 정답',
        '해설만 봄',
        '해결',
        '보관함',
        '전체 기록',
      ]
    : ['미풀이', '복습 필요', '다시 풀어보기', '정답', '보관함']
  if (notes && !f.status) f.status = '복습 필요'
  sub.push('정답 처리')
  const ar = notes ? [...miss(), ...deck.filter((q) => !stat(q).need)] : deck
  activeReview = ar.filter((q) => {
    const a = stat(q)
    return (
      (!card || cards(q)) &&
      inPart(q, f.part) &&
      (!f.unit || q.n + '강' === f.unit) &&
      (!f.kind || q.kind === f.kind) &&
      (!f.search ||
        [q.id, q.title, q.source, q.q]
          .join(' ')
          .toLowerCase()
          .includes(f.search.toLowerCase())) &&
      (!f.status ||
        ({
          미해결: a.unresolved,
          '다시 풀어보기': a.retry,
          '복습 필요': a.need,
          해결: !a.known && a.solved && a.ever,
          '정답 처리': !!a.known,
          '전체 기록': a.known || a.ever || a.history.length,
          보관함: a.saved,
        }[f.status] ??
          label(a.status) === f.status))
    )
  })
  if (years.includes(f.part)) activeReview.sort((a, b) => a.examNo - b.examNo)
  else if (f.part === '약점 변형')
    activeReview.sort((a, b) => priority(a) - priority(b))
  const partNote =
    f.part === mixName
      ? '강의별로 한 문제씩 섞고, 문제가 남은 강의를 돌아가며 끝까지 출제해요. 한 번 시작한 세트 안에서는 같은 문제가 반복되지 않아요.'
      : years.includes(f.part)
        ? '기말 한 회분 100점입니다. 소문항을 원문 순서대로 묶었어요. 묶음별 정답 수와 시험 점수는 달라요.'
        : f.part === '약점 변형'
          ? '같은 개념을 처음 보는 조건으로 풀어 보세요. 변형에서 맞혀도 원래 문제의 오답 기록은 남아요.'
          : f.part === '보강 문제'
            ? '보강 문제입니다. 미풀이를 선택하면 아직 채점하지 않은 문제가 나와요.'
            : f.part === '외부 심화'
              ? '강의에서 직접 다루지 않은 세부 조건도 들어 있어요. 수업과 기출을 먼저 확인하세요.'
              : f.part === '18강 연결'
                ? '17강 소켓에서 18강 HTTP로 이어지는 두 문제입니다.'
                : ''
  const remaining = activeReview.filter(available).length
  m.innerHTML =
    '<div class="section top"><div><small>SP RECALL　/　' +
    (notes ? 'REVIEW' : card ? 'FLASHCARDS' : 'LIBRARY') +
    '</small><h1>' +
    (notes ? '오답노트' : card ? '플래시카드' : '문제은행') +
    ' <em>' +
    activeReview.length +
    '</em></h1></div><div class="buttons">' +
    (notes ? logButton() : '') +
    (remaining
      ? (f.part === mixName
          ? btn('exam:filtered', '강의별 균등 랜덤', 'white')
          : btn(
              'mix',
              '랜덤 ' + Math.min(5, remaining) + '개',
              'white',
            )) + btn('all', '순서대로 풀기 →', 'primary')
      : '') +
    '</div></div>' +
    (notes
      ? '<p class="caption">' +
        '복습 필요에는 오답과 직접 고른 문제가 함께 나와요. 다시 맞히면 목록에서 빠져요.</p>' +
        '<div class="retry-tabs">' +
        btn(
          'pending',
          '복습 필요 ' + miss().length,
          f.status === '복습 필요' ? 'active' : '',
        ) +
        btn(
          'selected',
          '다시 풀어보기 ' + count(deck, (q) => stat(q).retry),
          f.status === '다시 풀어보기' ? 'active' : '',
        ) +
        '</div>'
      : '') +
    (partNote ? '<p class="caption">' + partNote + '</p>' : '') +
    (activeReview.length > remaining
      ? '<p class="caption">정답 처리한 문제는 출제하지 않아요. 취소하면 다시 나와요.</p>'
      : '') +
    '<div class="filters">' +
    (card ? '' : select('part', '전체 묶음', partitions())) +
    select(
      'unit',
      '전체 강의',
      names.map((_, i) => 13 + i + '강'),
    ) +
    (card
      ? ''
      : select('kind', '전체 유형', [
          ...new Set(
            deck
              .filter((q) => f.part !== mixName || eligible(q))
              .map((q) => q.kind),
          ),
        ])) +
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
          (q.extension ? '　' + esc(q.extension) : '') +
          paperLabel(q) +
          (q.added ? '<span class="fresh-tag">보강</span>' : '') +
          '</small>' +
          play(q, esc(q.title)) +
          (stat(q).known ? undoKnown(q) : '') +
          (notes && stat(q).retry ? retryButton(q) : '') +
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
        (notes &&
        f.status === '복습 필요' &&
        !f.unit &&
        !f.kind &&
        !f.search &&
        !f.part
          ? '복습할 문제가 없어요. 채점 후 다시 풀어보기를 누르면 여기에 모여요.'
          : notes &&
              f.status === '다시 풀어보기' &&
              !deck.some((q) => stat(q).retry)
            ? '직접 고른 문제가 없어요. 채점 결과나 풀이 기록에서 다시 풀어보기를 눌러 보세요.'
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
      if (s.id === 'part' && f.part === mixName && !mixKinds.includes(f.kind))
        delete f.kind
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
    '<small data-history="' +
      esc(q.id) +
      '">' +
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
            reports(r) +
            (r.memo ? '<p>메모　' + esc(r.memo) + '</p>' : '') +
            '</section>',
        )
        .join('') +
      (!a.history.length
        ? '<p>사이트에서 제출한 기록이 없습니다.</p>'
        : '<details><summary>해설 다시 보기</summary><p>' +
          explanationText(q.why) +
          '</p></details>') +
      '<div class="buttons history-tools">' +
      (a.known ? undoKnown(q) : btn('one:' + q.id, '지금 풀기', 'primary')) +
      (!a.known && (a.history.length || a.retry) ? retryButton(q) : '') +
      '</div>' +
      (q.anchor || q.challenge
        ? btn(
            'one:' + (q.anchor || q.challenge),
            q.anchor ? '기존 문제 열기' : '약점 변형 풀기',
            'paired-btn white',
          )
        : ''),
  )
}
function storeRun() {
  const q = queue[pos]
  if (q?.paper)
    return saveRun(draftKey(q), {draft, phase, memo: $('#memo')?.value || ''})
      .catch(() => toast('이 기기에 답안 초안을 저장하지 못했어요.'))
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
  items = items.filter((q, index) => index < i || available(q))
  if (i >= items.length) {
    if (route === 'play') return endRound()
    return toast('출제할 문제가 없어요.')
  }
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
    if (mode === '@@') {
      // Allow a wrap at an argument boundary before breaking a token.
      const code = t
        .replace(/([,(])(?=\S)/g, '$1<wbr>')
        .replace(
          /(?:&amp;)?[a-zA-Z_]\w*-&gt;[a-zA-Z_]\w*/g,
          '<span class="member">$&</span>',
        )
      blocks.push('<pre><code>' + code + '</code></pre>')
    } else if (mode === '##') {
      const [head, ...rows] = t.split('\n').map((row) => row.split('|'))
      const packed = head.length >= 3 || head.some((label) => label.length > 10)
      const balanced =
        head.length === 2 && head.every((h) => /^Thread \d+$/.test(h))
      const headers = head
        .map((col) => '<th scope="col">' + col + '</th>')
        .join('')
      const body = rows
        .map(
          (values) =>
            '<tr>' +
            values
              .map(
                (val, i) =>
                  '<td data-label="' +
                  head[i] +
                  '"><span>' +
                  val +
                  '</span></td>',
              )
              .join('') +
            '</tr>',
        )
        .join('')
      blocks.push(
        '<table class="' +
          (packed ? 'pack' : balanced ? 'simple paired' : 'simple') +
          '"><thead><tr>' +
          headers +
          '</tr></thead><tbody>' +
          body +
          '</tbody></table>',
      )
    } else blocks.push('<p>' + t + '</p>')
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
// Format only the displayed copy. Keep original answers for grading and export.
function explanationText(value) {
  let fenced = false
  const lines = String(value ?? '').split(/\r?\n/)
  const formatted = lines.map((line) => {
    if (/^\s*```/.test(line)) {
      fenced = !fenced
      return line
    }
    if (fenced || /^(?:\t| {4})/.test(line)) return line
    // Skip quoted strings and inline code when looking for separators.
    const parts = line.replace(
      /"(?:\\.|[^"\\])*"|`[^`]*`|(?<=[.!?;。])[ \t]+(?=(?:\((?:[a-zA-Z]|\d{1,2})\)|[①-⑳])[ \t])/g,
      (match) => (match.trim() ? match : '\n\n'),
    )
    return parts
      .split('\n\n')
      .map((part) => {
        const assignments = /^\s*(?:(?:\((?:[a-zA-Z]|\d{1,2})\)|[①-⑳])\s*)?[A-Z]\s*=(?!=)/
        if (!assignments.test(part)) return part
        return part.replace(
          /"(?:\\.|[^"\\])*"|`[^`]*`|(?<=[;,])[ \t]*(?=[A-Z][ \t]*=(?!=))|(?<=\.)[ \t]+(?=\S)/g,
          (match) => (match.trim() ? match : '\n'),
        )
      })
      .join('\n\n')
  })
  return esc(formatted.join('\n'))
}
function feedback(ai, kind = 'AI 채점') {
  if (!validGrade(ai)) return ''
  return (
    '<section class="grade-report"><div class="grade-heading"><b>' +
    esc(kind) +
    '<small class="model-name">' +
    esc(modelName(ai)) +
    '</small></b><strong>' +
    ai.score +
    '<small> / 100</small></strong></div>' +
    [
      ['good', '잘한 점'],
      ['missing', '보완할 점'],
      ['explanation', '풀이 해설'],
      ['example', '예시 답안'],
    ]
      .map(([k, title]) =>
        ai[k].trim()
          ? '<div><b>' + title + '</b><p>' + explanationText(ai[k]) + '</p></div>'
          : '',
      )
      .join('') +
    '<small>연습용 점수예요. 아래 참고 해설과 비교해 보세요.</small></section>'
  )
}
function reports(record) {
  const first = record.firstAI
  if (first)
    return (
      feedback(record.ai, '재검토 결과') +
      '<details class="first-grade"><summary>첫 채점 보기　' +
      esc(modelName(first)) +
      '　' +
      first.score +
      '점</summary>' +
      feedback(first, '첫 채점') +
      '</details>'
    )
  const allow =
    state.personal &&
    record.uid &&
    record.result === '부분' &&
    validGrade(record.ai) &&
    record.ai.score > 0 &&
    record.ai.score < 100
  return (
    feedback(record.ai) +
    (allow
      ? '<div class="review-tools">' +
        btn('recheck:' + record.uid, 'GPT-6.3 Astra로 재검토', 'white') +
        '<p class="caption" role="status">같은 답안을 다시 채점해요. 추가 비용이 들며 점수는 오르거나 내려갈 수 있어요.</p></div>'
      : '')
  )
}
async function recheck(uid, button) {
  if (!state.personal || busy || !button) return
  const row = withReviews(all()).find(
    (r) => r.uid === uid && r.type === 'attempt',
  )
  if (
    !row ||
    row.firstAI ||
    row.result !== '부분' ||
    !validGrade(row.ai) ||
    !row.answer ||
    !by[row.id]
  )
    return
  const q = by[row.id],
    status = button.parentElement.querySelector('[role=status]')
  const dialog = pop.open
  busy = true
  button.disabled = true
  status.textContent = '채점 PC에 연결하고 있어요.'
  try {
    const ai = await requestGrade(
      await identity(state.legacy),
      q,
      row.answer,
      () => {
        status.textContent =
          'GPT-6.3 Astra가 같은 답안을 독립적으로 검토하고 있어요.'
      },
      true,
    )
    if (!withReviews(all()).find((r) => r.uid === uid)?.firstAI)
      await save({ type: 'review', target: uid, id: q.id, ai })
    update()
    if (route === 'play' && phase === 'graded' && round.at(-1)?.uid === uid)
      exercise()
    else if (route === 'end') finish()
    else if (route !== 'play') render()
    if (dialog && pop.open) history(q)
  } catch (err) {
    status.textContent =
      (gradeErrors[err.message] || '재검토 결과를 저장하지 못했어요.') +
      ' 첫 채점은 그대로예요.'
    status.classList.add('alert')
  } finally {
    busy = false
    button.disabled = false
  }
}
const gradeErrors = {
  notPartial: '이 답안의 부분 점수 기록을 채점 PC에서 찾지 못했어요.',
  offline:
    '채점 PC에 연결되지 않아요. PC에서 ‘AI 채점 켜기’를 실행하고 다시 시도하세요.',
  budget: '이 채점 프로그램의 사용 한도에 도달했어요.',
  quota: 'OpenAI API 잔액이나 이용 한도를 확인하세요.',
  rate: '요청이 많아요. 잠시 뒤 다시 시도하세요.',
  busy: '다른 답안을 채점하고 있어요. 잠시 뒤 다시 시도하세요.',
  auth: '채점 PC에서 OpenAI API 키를 확인해 주세요.',
  model: '채점 모델을 사용할 수 없어요. 채점 PC에서 모델 설정을 확인하세요.',
  timeout:
    '채점 결과가 아직 도착하지 않았어요. 같은 답안으로 확인하면 저장된 결과를 불러와요.',
  pending: '이 답안은 이전 요청의 결과를 확인하지 못해 중복 결제를 막았어요.',
  review: '채점 근거가 부족해 점수를 매기지 않았어요. 참고 해설을 확인하세요.',
  answer: '답안은 6,000자 이내로 적고 접속 링크나 인증 정보는 빼 주세요.',
}
async function evaluateAnswer(q) {
  if (busy || !state.personal || q.opts || cards(q) || phase !== 'ask') return
  const box = $('#answer'),
    button = $('[data-go=ai]'),
    status = $('#aiStatus')
  draft = box.value.trim()
  if (!draft) {
    box.focus()
    return toast('채점할 답안을 입력하세요.')
  }
  busy = true
  box.readOnly = true
  button.disabled = true
  button.textContent = '연결 중…'
  status.classList.remove('alert')
  status.textContent = '채점 PC에 연결하고 있어요.'
  let ai
  try {
    await storeRun()
    ai = await requestGrade(await identity(state.legacy), q, draft, () => {
      button.textContent = '채점 중…'
      status.textContent = '답안과 참고 해설을 비교하고 있어요.'
    })
  } catch (err) {
    status.textContent =
      (gradeErrors[err.message] || '채점 결과를 받지 못했어요.') +
      ' 답안은 그대로예요. 직접 비교할 수도 있어요.'
    status.classList.add('alert')
  } finally {
    busy = false
    box.readOnly = false
    button.disabled = false
    button.textContent = 'AI 채점 및 해설'
  }
  if (ai) return grade(aiMark(ai.score), ai)
}
function exercise() {
  const q = queue[pos],
    a = stat(q),
    ask = phase === 'ask',
    self = phase === 'self',
    answered = phase === 'graded'
  const show = q.opts || cards(q),
    canGrade = state.personal && !show,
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
    (q.paper ? q.key + '　' + q.points + '점' : q.id) +
    paperLabel(q) +
    (q.extension ? '　' + esc(q.extension) : '') +
    '</div><div class="reading" lang="' + (q.paper ? 'ko' : 'en') + '">' +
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
    (ask && canGrade
      ? '<p class="caption ai-status" role="status" id="aiStatus">문제와 참고 해설, 답안을 OpenAI로 보내요. 일반 문제는 GPT-6.2 Sol, 복잡한 실행 순서와 동기화 문제는 GPT-6.3 Astra가 채점해요. 채점 PC가 켜져 있어야 해요.</p>'
      : '') +
    (ask
      ? '<div class="buttons">' +
        (canGrade ? btn('ai', 'AI 채점 및 해설', 'primary') : '') +
        btn(
          'submit',
          cards(q) ? '카드 뒤집기 ↻' : q.opts ? '채점하기' : '직접 비교',
          canGrade ? 'white' : 'primary',
        ) +
        (!cards(q) ? btn('reveal', '모르겠어요', 'white') : '') +
        btn('known-next:' + q.id, '정답 처리하고 넘기기 →', 'known-next') +
        '</div><p class="known-hint">정답 처리하면 다시 나오지 않아요.</p>'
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
        (answered && r.ai ? reports(r) + '<b>참고 해설</b>' : '') +
        '<p class="explanation">' +
        explanationText(q.why) +
        '</p>' +
        (q.anchor || q.challenge
          ? '<p class="paired-note">' +
            (q.anchor
              ? '연결된 기존 문제　' + esc(q.anchor)
              : '같은 개념의 약점 변형　' + esc(q.challenge)) +
            '</p>'
          : '') +
        '<details><summary>출처와 원문 위치</summary><p>' +
        esc(q.source) +
        (q.n === 20 ? '<br>95번 20강 개정본 ' : '<br>94번 강의 합본 ') +
        esc(q.pages) +
        '쪽</p><p>' +
        esc(q.basis) +
        '</p>' +
        (q.url && /^https:\/\//.test(q.url)
          ? '<p><a href="' +
            esc(q.url) +
            '" rel="noopener noreferrer" target="_blank">외부 문제 원출처 ↗</a></p>'
          : '') +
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
          : '<div class="retry-notice" role="status"></div><div class="buttons">' +
            btn(
              'next',
              pos + 1 === queue.length ? '결과 보기 →' : '다음 문제 →',
              'primary',
            ) +
            retryButton(q) +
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
async function grade(result, ai) {
  if (busy || phase === 'graded') return
  busy = true
  const q = queue[pos]
  try {
    const uid = await save({
      type: 'attempt',
      id: q.id,
      result,
      method: ai ? 'ai' : q.opts ? 'choice' : 'self',
      ...(ai ? { ai } : {}),
      answer: draft,
      memo: $('#memo')?.value || '',
    })
    round.push({ uid, id: q.id, result, ...(ai ? { ai } : {}) })
    phase = 'graded'
    update()
    exercise()
    if (q.paper) {
      await saveRun(draftKey(q), null)
    } else if (pos + 1 === queue.length) {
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
function endRound() {
  if (queue[pos]?.paper) return go('paper', {paper: queue[pos].paper})
  savedRun = null
  go('end')
  return saveRun(state.runKey, null)
}
function advance() {
  if (queue[pos]?.paper && pos + 1 < queue.length)
    return openFinal(queue, pos + 1, round)
  if (pos + 1 < queue.length) return start(queue, pos + 1, round)
  return endRound()
}
async function markKnown(q, value) {
  if (!!stat(q).known === value) return
  busy = true
  try {
    await save({ type: 'known', id: q.id, value })
    update()
    if (value) {
      if (q.paper) await saveRun(draftKey(q), null)
      round.push({ id: q.id, result: '정답', known: true })
      await advance()
      toast(q.id + ' 정답 처리 완료')
      $('#toast').insertAdjacentHTML('beforeend', undoKnown(q))
    } else {
      if (pop.open) pop.close()
      if (route === 'end') finish()
      else if (route !== 'play') render()
      toast('정답 처리를 취소했어요. 다음 연습부터 다시 나와요.')
    }
  } catch {
    toast('변경을 저장하지 못했어요. 저장 공간을 확인하세요.')
  } finally {
    busy = false
  }
}
function finish() {
  const counted = round.filter((r) => !r.known || stat(by[r.id]).known)
  const bad = counted.filter((x) => x.result !== '정답' && available(by[x.id]))
  const manual = count(counted, (r) => r.known)
  const nextSize = lectureCount(examPool())
  m.innerHTML =
    '<section class="sheet"><small>SESSION REPORT</small><h1>이번 연습을 마쳤어요.</h1><p>' +
    marks
      .map((x) => label(x) + ' ' + count(counted, (r) => r.result === x))
      .join('　') +
    (manual ? ' (직접 풀이 없이 정답 처리 ' + manual + '개 포함)' : '') +
    '</p><div class="buttons">' +
    (bad.length
      ? btn('again', '다시 풀기 ' + bad.length + '개', 'primary')
      : '') +
    (nextSize && queue.length >= nextSize &&
    queue.every(eligible) &&
    lectureCount(queue) === queue.length
      ? btn('exam:round', '다음 ' + nextSize + '문제 →', 'primary')
      : '') +
    btn('notes', '오답노트', 'white') +
    logButton() +
    (originView?.route && originView.route !== 'home'
      ? btn('return', '목록으로', 'link')
      : btn('home', '홈으로', 'link')) +
    '</div></section><div class="rows">' +
    round
      .map(
        (r) =>
          '<article><div>' +
          play(by[r.id], esc(by[r.id].title)) +
          (r.known && available(by[r.id]) ? '<small>정답 처리 취소됨</small>' : retryButton(by[r.id])) +
          '</div>' +
          badge(by[r.id]) +
          btn('history:' + r.id, '기록', 'link') +
          '</article>',
      )
      .join('') +
    '</div>'
}
function account() {
  modal(
    '<small>개인 공부방</small><h2>아이디와 동기화</h2><p id="cloudtext">' +
      esc(state.status) +
      '</p><p>' +
      (state.mobile
        ? '새 폰에서도 같은 아이디로 로그인하면 기출 원문과 동기화한 기록이 열려요.'
        : '한글 아이디를 등록하면 새 폰에서도 QR 없이 원문과 기록을 열 수 있어요.') +
      '</p>' +
      '<div class="buttons">' +
      btn('sync', '지금 동기화', 'primary') +
      btn('showid', '아이디 확인', 'white') +
      btn(
        'alias',
        state.mobile ? '기기 공용 아이디 관리' : '한글 아이디 등록',
        'white',
      ) +
      '</div><p id="privateid"></p><label><input id="remember" type="checkbox" ' +
      (localStorage['sp-access'] === accessToken ? 'checked' : '') +
      '> 이 기기에서 로그인 유지</label><hr>' +
      '<div class="buttons">' +
      btn('qr', '다른 기기용 QR', 'white') +
      btn('copy', '로그인 링크 복사', 'white') +
      '</div><div id="qr"></div>' +
      '<hr><p class="caption">제출한 답안, 복습 메모, 별표와 다시 풀기 선택을 동기화해요. 쓰던 답과 이어 풀기 위치는 이 기기에 남아요. 공개 Nostr 릴레이에 암호문을 보내며 공개키와 저장 시각은 보입니다. 장기 보관이 필요하면 백업하세요.</p><div class="buttons">' +
      logButton() +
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

const logButton = () =>
  btn('studylog', '공부 기록 다운로드 ↓', 'white studylog')
function exportLog(catalog = deck) {
  const rows = withReviews(all()).filter((r) =>
    ['pin', 'attempt', 'retry', 'known'].includes(r.type),
  )
  if (!rows.length)
    return toast(
      '이 기기에 저장된 풀이와 별표가 아직 없어요. 다른 기기에서 풀었다면 먼저 동기화하세요.',
    )
  const now = new Date()
  const stamp = new Date(now.getTime() + 9 * 3600000)
    .toISOString()
    .slice(0, 19)
    .replaceAll(':', '')
    .replace('T', '_')
  let md = studyLog({ deck: catalog === deck ? [...deck, ...finals] : catalog, rows, names, now })
  if (catalog !== deck)
    md =
      '# 이전 풀이 기록\n\n개인 공부방 진도와 별도로 보관한 기록입니다.\n\n' +
      md
  md +=
    '\n이 기기에 저장되거나 동기화된 기록만 포함했습니다. 작성 중인 답안은 제외했습니다.\n'
  if (state.missing) md += '일부 저장된 기록을 불러오지 못했습니다.\n'
  download(md, 'text/markdown;charset=utf-8', '시프_공부기록_' + stamp + '.md')
  toast(
    'ChatGPT에 첨부할 수 있어요. 올리기 전에 답안과 메모의 개인정보를 확인하세요.',
  )
}
function download(data, mime, name) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([data], { type: mime }))
  link.download = name
  link.hidden = true
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
async function handle(act, button) {
  const [a, id] = act.split(':'),
    q = by[id],
    cur = queue[pos]
  if (!deck.length) {
    if (a === 'archive' && !state.personal) {
      busy = true
      button.disabled = true
      try {
        const res = await fetch('legacy-prompts.json')
        if (!res.ok) throw Error('fetch')
        exportLog(await res.json())
      } finally {
        busy = false
        button.disabled = false
      }
    }
    return
  }
  if (a === 'recheck') return recheck(id, button)
  if (a === 'studylog') return exportLog()
  if (a === 'reload-finals') return location.reload()
  if (['paper','take','redo','retake'].includes(a) && paperItems(id).length) {
    const {items, remaining, review} = paperInfo(id)
    const selected = a === 'take' ? remaining : a === 'redo' ? review : items.filter(available)
    if (a === 'paper' || !selected.length) return go('paper', {paper:id})
    return openFinal(selected)
  }
  if (a === 'one' && q?.paper && available(q)) return openFinal([q])
  if (a === 'known') return go('bank', { status: '정답 처리' })
  if (a === 'unmark' && q) return markKnown(q, false)
  if (a === 'known-next' && q === cur && route === 'play' && phase === 'ask')
    return markKnown(q, true)
  if (a === 'alias') return aliasForm()
  if (a === 'later') {
    localStorage['sp-skipped'] = '1'
    pop.close()
    return
  }
  if (a === 'return') {
    if (route === 'play' && cur?.paper && phase !== 'graded') await storeRun()
    return returnList()
  }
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
    return download(await asset('notes'), 'application/pdf', 'SP_출제근거.pdf')
  if (a === 'selected' || a === 'pending') {
    const status = a === 'selected' ? '다시 풀어보기' : '복습 필요'
    if (route !== 'notes') return go('notes', { status })
    filter.status = status
    list()
    return
  }
  if (a === 'retry' && q) {
    const value = !stat(q).retry
    busy = true
    try {
      await save({ type: 'retry', id, value })
      update()
      refreshRetryButtons()
      if (route === 'end') finish()
      if (route === 'paper') paperBoard()
      if (['notes', 'bank', 'cards'].includes(route)) list()
      const message = value
        ? (q.paper ? q.paper + '형 복습에 담았어요.' : '오답노트의 ‘다시 풀어보기’에 담았어요.')
        : stat(q).unresolved
          ? '선택을 취소했어요. 미해결 문제에는 남아 있어요.'
          : '다시 풀기를 취소했어요.'
      const notice = !pop.open && $('#feedback .retry-notice')
      if (notice) notice.textContent = message
      else toast(message)
    } catch {
      toast('다시 풀기 선택을 저장하지 못했어요.')
    } finally {
      busy = false
    }
    return
  }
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
  if (a === 'one') return available(q) ? start([q]) : history(q)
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
  if (a === 'exam') {
    const candidates = id === 'filtered' ? activeReview : deck
    return start(balanced(candidates.filter((q) => eligible(q) && available(q)), seen, id === 'round'))
  }
  if (a === 'review') return start(miss())
  if (a === 'quick') return start(onePerLecture())
  if (a === 'part') return go('bank', { part: id })
  if (a === 'target') {
    const paired = variants()
    const candidates = (paired.length ? paired : deck.filter((q) => q.added)).filter(available)
    const pending = candidates
      .filter((q) => !stat(q).solved)
      .sort((a, b) => priority(a) - priority(b))
    return start(pending.length ? pending : candidates)
  }
  if (a === 'all') return start(activeReview)
  if (a === 'mix') return start(shuffle(activeReview.filter(available)).slice(0, 5))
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
    if (a === 'ai') return evaluateAnswer(cur)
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
  else if (a === 'next' && phase === 'graded') return advance()
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-go]')
  if (!b || busy) return
  handle(b.dataset.go, b).catch(() =>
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
  refreshRetryButtons()
  if (route === 'play' && $('.path .star')) {
    $('.path .star').outerHTML = pinButton(queue[pos])
    if (
      !busy &&
      phase === 'graded' &&
      round.at(-1)?.firstAI &&
      !$('#feedback .first-grade')
    )
      exercise()
  }
  if (!busy && route === 'end') finish()
  if (!busy && pop.open) {
    const q = by[pop.querySelector('[data-history]')?.dataset.history]
    if (q && stat(q).history.some((r) => r.firstAI)) history(q)
  }
  if (route === 'home') home()
  else if (route === 'paper' && !busy) paperBoard()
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
if (location.hash) window.history.replaceState(null, '', location.pathname + location.search)
openingAlias = fragment.startsWith('setup=')
const initial =
  (openingAlias ? fragment.slice(6) : fragment) ||
  sessionStorage['sp-access'] ||
  localStorage['sp-access']
if (initial) enter(initial, localStorage['sp-access'] === initial, !!fragment)
else welcome()
