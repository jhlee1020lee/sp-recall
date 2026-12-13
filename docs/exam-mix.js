export const mixName = '전 범위 실전'
export const mixKinds = ['교수 기출', '기출 변형', '기출형 예상', '외부 변형']

export function eligible(q) {
  return (
    Number.isInteger(q.n) &&
    q.n >= 13 &&
    q.n <= 21 &&
    !q.extension &&
    mixKinds.includes(q.kind)
  )
}

export function shuffle(items) {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// Shuffle before stable sorting so equal exposure never favors earlier IDs.
export function balanced(items, seen, singlePass = false) {
  const groups = new Map()
  for (const q of shuffle(items)) {
    if (!groups.has(q.n)) groups.set(q.n, [])
    groups.get(q.n).push(q)
  }
  for (const group of groups.values()) group.sort((a, b) => seen(b) - seen(a))
  const result = []
  while (groups.size) {
    const order = shuffle([...groups.keys()])
    // Avoid the same lecture twice across a pass boundary when possible.
    if (order.length > 1 && order[0] === result.at(-1)?.n)
      order.push(order.shift())
    for (const n of order) {
      const group = groups.get(n)
      result.push(group.pop())
      if (!group.length) groups.delete(n)
    }
    if (singlePass) break
  }
  return result
}
