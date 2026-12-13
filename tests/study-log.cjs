const test = require('node:test')
const assert = require('node:assert/strict')

let studyLog
test.before(async () => {
  studyLog = (await import('../docs/study-log.js')).studyLog
})

const now = new Date('2026-12-13T16:20:30Z')
const names = ['프로세스', '예외']
const question = {
  id: 'Q1',
  title: '합계',
  n: 13,
  kind: '짧은 퀴즈',
  q: 'Find the sum.\n@@\nint n = 1 + 1;\n@@',
  source: '연습문제 1번',
  pages: '2~3',
  opts: ['two', 'one'],
  ans: 0,
  why: '두 수를 더한다.',
}
const attempt = (id, t, result, extra = {}) => ({
  type: 'attempt',
  id,
  t,
  result,
  ...extra,
})
const pin = (id, t, value) => ({ type: 'pin', id, t, value })
const log = (deck, rows) => studyLog({ deck, rows, names, now })

test('정답 처리와 취소는 기존 오답과 선택 기록을 보존하고 풀이 수를 늘리지 않는다', () => {
  const rows = [
    attempt('Q1', 1, '오답'),
    { id: 'Q1', t: 2, type: 'retry', value: true },
    { id: 'Q1', t: 3, type: 'known', value: true },
  ]
  const marked = log([question], rows)
  assert.match(marked, /직접 풀이 1회 \(정답 0, 부분 정답 0, 오답 1\)/)
  assert.match(marked, /직접 고른 다시 풀기　없음/)
  assert.match(marked, /마지막 풀이가 오답인 문제　없음/)
  const undone = log([question], [...rows, { id: 'Q1', t: 4, type: 'known', value: false }])
  assert.match(undone, /직접 고른 다시 풀기　Q1/)
  assert.match(undone, /마지막 풀이가 오답인 문제　Q1/)
})

test('재풀이와 해설 열람을 나누고 문항마다 한 번만 정답과 출처를 싣는다', () => {
  const rows = [
    attempt('Q1', 3000, '정답', { method: 'choice', answer: 'two' }),
    attempt('Q1', 1000, '오답', { answer: 'one', memo: '처음 기록' }),
    attempt('Q1', 4000, '해설', { answer: '답안 초안' }),
    attempt('Q2', 2000, '부분', { method: 'self', answer: '중간 계산' }),
  ]
  const deck = [
    question,
    {
      id: 'Q2',
      n: 20,
      pages: '11',
      q: 'Fill in.\n##\nA|B\n1|2\n##',
      source: '두 번째 문제',
      why: '표 해설',
      basisPage: 7,
    },
  ]
  const original = structuredClone({ deck, rows })
  const s = log(deck, rows)
  assert.deepEqual({ deck, rows }, original)
  assert.equal(s, log(deck, rows))
  assert.match(s, /2026-12-14 01:20:30 \(한국 시간\)/)
  assert.match(s, /직접 풀이 3회 \(정답 1, 부분 정답 1, 오답 1\)/)
  assert.match(s, /문제별 마지막 풀이 2개 \(정답 1, 부분 정답 1, 오답 0\)/)
  assert.match(s, /재풀이 1문제, 1회/)
  assert.match(s, /재풀이로 맞힌 문제　Q1/)
  assert.match(s, /마지막 풀이가 부분 정답인 문제　Q2/)
  assert.match(s, /해설 열람 1회, 해설만 본 항목 0개/)
  assert.match(
    s,
    /마지막 직접 풀이 정답[\s\S]+09:00:01 \/ 1차 풀이 \/ 오답 \/ 객관식 자동 채점/,
  )
  assert.match(
    s,
    /처음 기록[\s\S]+2차 풀이 \/ 정답[\s\S]+해설만 봄[\s\S]+열람 전 초안[\s\S]+답안 초안/,
  )
  assert.match(s, /부분 정답 \/ 자가 채점[\s\S]+중간 계산/)
  assert.match(
    s,
    /13강 프로세스[\s\S]+int n = 1 \+ 1;[\s\S]+A\. two\n    B\. one/,
  )
  assert.match(s, /A\|B\n    1\|2/)
  assert.match(s, /94번 강의 합본 2~3쪽/)
  assert.match(s, /95번 20강 개정본 11쪽\n    출제 근거 7쪽/)
  for (const term of [
    '정답 A. two',
    '두 수를 더한다.',
    '연습문제 1번',
    'Find the sum.',
  ]) {
    assert.equal(s.split(term).length, 2, term)
  }
})

test('북마크와 미풀이 항목의 해설을 가리고 과거 대화를 사이트 풀이에 합치지 않는다', () => {
  const s = log(
    [
      question,
      { id: 'Q2', title: '이전 기록', prior: '오답', note: '지난번 메모' },
      { id: 'Q3', title: '아직 안 본 문제', why: '노출 금지' },
      { id: 'Q4', q: 'Read', why: '열람한 설명' },
    ],
    [
      pin('Q1', 2000, true),
      pin('Q2', 3000, false),
      pin('Q2', 1000, true),
      attempt('Q4', 3000, '해설', { memo: '복습 필요' }),
      attempt('Q4', 4000, '해설'),
    ],
  )
  assert.match(s, /현재 북마크 1개/)
  assert.match(s, /직접 풀이 0회/)
  assert.match(s, /해설 열람 2회, 해설만 본 항목 1개/)
  assert.match(s, /사이트 풀이 기록 없음 \/ 북마크 중/)
  assert.match(
    s,
    /이전 강의 대화[\s\S]+오답[\s\S]+지난번 메모[\s\S]+북마크 추가[\s\S]+북마크 해제/,
  )
  assert.match(s, /복습 필요[\s\S]+열람한 설명/)
  assert.doesNotMatch(s, /정답 A\.|두 수를 더한다|아직 안 본 문제|노출 금지/)
})

test('카드 기억 여부와 메모를 자기평가로만 센다', () => {
  const s = log(
    [{ id: 'C', kind: '플래시카드', q: 'front', why: 'back' }],
    [
      attempt('C', 1000, '오답'),
      attempt('C', 2000, '부분', { memo: '아직 헷갈림' }),
      attempt('C', 3000, '정답'),
    ],
  )
  assert.match(s, /직접 풀이 0회/)
  assert.match(s, /카드 자기평가 3회 \(기억함 1, 헷갈림 1, 다시 보기 1\)/)
  assert.match(s, /카드별 마지막 평가 1개 \(기억함 1, 헷갈림 0, 다시 보기 0\)/)
  assert.match(s, /반복 평가 1장, 2회/)
  assert.match(
    s,
    /front[\s\S]+아직 헷갈림[\s\S]+3차 자기평가 \/ 기억함[\s\S]+카드 뒷면[\s\S]+back/,
  )
  assert.doesNotMatch(s, /답안 기록 없음/)
})

test('AI 평가와 답안의 줄바꿈을 보존하고 부가 정보와 인증 정보는 제외한다', () => {
  const key = 'sk-' + 'S'.repeat(30)
  const privateId = 'h'.repeat(43)
  const s = log(
    [{ id: 'A', q: 'How?', why: '원 해설', account: '금지 항목' }],
    [
      { type: 'profile', id: 'A', name: '금지 항목', answer: '금지 항목' },
      attempt('A', 1000, '오답', {
        uid: '금지 항목',
        method: 'ai',
        apiKey: '금지 항목',
        answer: '문장\r\n### 가짜 제목\n    코드\n' + key + ' ' + privateId,
        memo: 'https://example.org/sp-recall/#room-secret password=숨김값 abcde-12345-fghij-67890',
        ai: {
          score: 0,
          good: '근거 제시',
          missing: '조건 누락',
          explanation: '계산 오류',
          example: '새 예시',
          raw: '금지 항목',
        },
      }),
    ],
  )
  assert.match(s, /오답 \/ AI 채점/)
  assert.match(s, /문장\n    ### 가짜 제목\n        코드/)
  assert.match(
    s,
    /AI 점수 0\/100[\s\S]+근거 제시[\s\S]+조건 누락[\s\S]+계산 오류[\s\S]+새 예시[\s\S]+원 해설/,
  )
  assert.doesNotMatch(
    s,
    /금지 항목|room-secret|숨김값|abcde-12345|^### 가짜 제목/m,
  )
  assert.ok(!s.includes(key) && !s.includes(privateId))
})

test('내용이 없거나 원문을 찾을 수 없을 때 기록을 지어내지 않는다', () => {
  assert.match(log([question], []), /저장된 학습 기록이 없습니다/)
  const s = log(
    [],
    [
      null,
      attempt('X', 1000, '없는 결과', { answer: '기록 외 내용' }),
      attempt('Y', NaN, '부분', { answer: '기존 답안', ai: { score: 110 } }),
      { id: 'Y', type: 'unknown', memo: '기록 외 내용' },
    ],
  )
  assert.match(
    s,
    /### Y[\s\S]+원문을 찾을 수 없습니다[\s\S]+시각 미확인[\s\S]+기존 답안/,
  )
  assert.doesNotMatch(s, /기록 외 내용|110\/100|undefined|NaN/)
})

test('다시 풀기 선택은 정답과 북마크를 유지하고 다시 맞히거나 취소하면 풀린다', () => {
  const pick = (t, value) => ({ type: 'retry', id: 'Q1', t, value })
  const rows = [pin('Q1', 1, true), attempt('Q1', 2, '정답'), pick(3, true)]
  const chosen = log([question], rows)
  assert.match(chosen, /직접 풀이 1회 \(정답 1, 부분 정답 0, 오답 0\)/)
  assert.match(chosen, /직접 고른 다시 풀기　Q1/)
  assert.match(chosen, /현재 북마크 1개/)
  for (const r of ['부분', '오답', '해설'])
    assert.match(
      log([question], [...rows, attempt('Q1', 4, r)]),
      /직접 고른 다시 풀기　Q1/,
    )
  for (const r of [pick(4, false), attempt('Q1', 4, '정답')]) {
    const text = log([question], [r, ...rows])
    assert.match(text, /직접 고른 다시 풀기　없음/)
    assert.match(text, /현재 북마크 1개/)
  }
})
