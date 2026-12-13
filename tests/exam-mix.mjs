import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { balanced, eligible } from '../docs/exam-mix.js'

const personal = process.argv[2]
const source = personal || new URL('../docs/legacy-prompts.json', import.meta.url)
const pool = JSON.parse(readFileSync(source, 'utf8')).filter(eligible)
const counts = {}
for (const q of pool) counts[q.kind] = (counts[q.kind] || 0) + 1
assert.deepEqual(counts, personal
  ? { '교수 기출': 48, '기출 변형': 29, '기출형 예상': 27, '외부 변형': 36 }
  : { '기출 변형': 77, '기출형 예상': 27, '외부 변형': 52 })
const ids = new Set(pool.map(q => q.id))
assert.equal(ids.size, pool.length)
const attempts = new Map()
const seen = q => attempts.get(q.id) || 0
const first = new Set()
for (let i = 0; i < 1000; i++) {
  const all = balanced(pool, seen)
  assert.equal(all.length, pool.length)
  assert.deepEqual(new Set(all.map(q => q.id)), ids)
  for (let j = 0; j < all.length;) {
    const remaining = new Set(all.slice(j).map(q => q.n))
    const pass = all.slice(j, j + remaining.size)
    assert.deepEqual(new Set(pass.map(q => q.n)), remaining)
    if (j && remaining.size > 1) assert.notEqual(all[j - 1].n, all[j].n)
    j += pass.length
  }
  const round = balanced(pool, seen, true)
  assert.equal(round.length, 9)
  first.add(round[0].n)
  assert.deepEqual(new Set(round.map(q => q.n)), new Set([13,14,15,16,17,18,19,20,21]))
  for (const q of round) {
    assert.equal(seen(q), Math.min(...pool.filter(x => x.n === q.n).map(seen)))
    attempts.set(q.id, seen(q) + 1)
  }
}
assert.equal(first.size, 9)
assert.equal(attempts.size, ids.size)
console.log('PASS 1000 rounds and 1000 full orders', pool.length, counts)
