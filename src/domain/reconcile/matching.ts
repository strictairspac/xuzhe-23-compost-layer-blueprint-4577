// 纯二部图算法：最大匹配（Hopcroft–Karp）与“出现在所有最大匹配中的边”判定。
// 左顶点＝已签凭证，右顶点＝现场实称；一条边代表一对可配候选。

export type Edge = [left: string, right: string]
export type EdgeRole = 'mandatory' | 'optional' | 'blocked'

export const edgeKey = (left: string, right: string) => left + '|' + right

type Adjacency = Map<string, string[]>

/** Hopcroft–Karp 最大匹配，返回两侧的配对表。 */
export function hopcroftKarp(leftIds: string[], adjacency: Adjacency) {
  const pairLeft = new Map<string, string>()
  const pairRight = new Map<string, string>()
  const distance = new Map<string, number>()

  function breadthFirst() {
    const queue: string[] = []
    for (const left of leftIds) {
      if (pairLeft.has(left)) {
        distance.set(left, Number.POSITIVE_INFINITY)
      } else {
        distance.set(left, 0)
        queue.push(left)
      }
    }
    let reachesFreeRight = false
    while (queue.length) {
      const left = queue.shift()!
      for (const right of adjacency.get(left) ?? []) {
        const nextLeft = pairRight.get(right)
        if (nextLeft === undefined) {
          reachesFreeRight = true
        } else if (distance.get(nextLeft) === Number.POSITIVE_INFINITY) {
          distance.set(nextLeft, (distance.get(left) ?? 0) + 1)
          queue.push(nextLeft)
        }
      }
    }
    return reachesFreeRight
  }

  function depthFirst(left: string): boolean {
    for (const right of adjacency.get(left) ?? []) {
      const nextLeft = pairRight.get(right)
      if (
        nextLeft === undefined ||
        ((distance.get(nextLeft) ?? Number.POSITIVE_INFINITY) === (distance.get(left) ?? 0) + 1 &&
          depthFirst(nextLeft))
      ) {
        pairLeft.set(left, right)
        pairRight.set(right, left)
        return true
      }
    }
    distance.set(left, Number.POSITIVE_INFINITY)
    return false
  }

  while (breadthFirst()) {
    for (const left of leftIds) {
      if (!pairLeft.has(left)) depthFirst(left)
    }
  }
  return { pairLeft, pairRight, size: pairLeft.size }
}

/** 简单 Kuhn 增广路匹配，作为测试 oracle，及小规模兜底。 */
export function kuhnSize(leftIds: string[], edges: Edge[]) {
  const adjacency = new Map<string, string[]>()
  for (const [left, right] of edges) {
    const list = adjacency.get(left) ?? []
    list.push(right)
    adjacency.set(left, list)
  }
  const pairRight = new Map<string, string>()
  const visit = (left: string, seen: Set<string>): boolean => {
    for (const right of adjacency.get(left) ?? []) {
      if (seen.has(right)) continue
      seen.add(right)
      if (!pairRight.has(right) || visit(pairRight.get(right)!, seen)) {
        pairRight.set(right, left)
        return true
      }
    }
    return false
  }
  let size = 0
  for (const left of leftIds) if (visit(left, new Set())) size++
  return size
}

function reachable(seeds: string[], arcs: Map<string, string[]>) {
  const seen = new Set(seeds)
  const queue = [...seeds]
  while (queue.length) {
    const node = queue.shift()!
    for (const next of arcs.get(node) ?? []) {
      if (!seen.has(next)) {
        seen.add(next)
        queue.push(next)
      }
    }
  }
  return seen
}

function reverse(arcs: Map<string, string[]>) {
  const reversed = new Map<string, string[]>()
  for (const [node, outs] of arcs) {
    if (!reversed.has(node)) reversed.set(node, [])
    for (const next of outs) {
      const list = reversed.get(next) ?? []
      list.push(node)
      reversed.set(next, list)
    }
  }
  return reversed
}

/** 递归 Tarjan 强连通分量，业务图规模小，递归深度可控。 */
function tarjan(nodes: string[], arcs: Map<string, string[]>) {
  let cursor = 0
  const index = new Map<string, number>()
  const low = new Map<string, number>()
  const stack: string[] = []
  const onStack = new Set<string>()
  const component = new Map<string, number>()

  const visit = (node: string) => {
    index.set(node, cursor)
    low.set(node, cursor)
    cursor++
    stack.push(node)
    onStack.add(node)
    for (const next of arcs.get(node) ?? []) {
      if (!index.has(next)) {
        visit(next)
        low.set(node, Math.min(low.get(node)!, low.get(next)!))
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node)!, index.get(next)!))
      }
    }
    if (low.get(node) === index.get(node)) {
      const componentId = component.size
      let popped: string
      do {
        popped = stack.pop()!
        onStack.delete(popped)
        component.set(popped, componentId)
      } while (popped !== node)
    }
  }

  for (const node of nodes) if (!index.has(node)) visit(node)
  return component
}

export type Classification = {
  size: number
  pairLeft: Map<string, string>
  pairRight: Map<string, string>
  roles: Map<string, EdgeRole>
}

/**
 * 对每条边给出分类：
 * - mandatory：每一种最大匹配都包含这条边（带队员无需选择，自动确认）
 * - optional：存在包含它的最大匹配，但不是所有最大匹配都包含（带队员手选）
 * - blocked：不存在包含它的最大匹配（选了就凑不出最多项，禁止确认）
 *
 * 残量有向图：未匹配边定向 左→右，匹配边定向 右→左。
 * 交替环对应强连通分量；自由左点出发的交替路、通向自由右点的交替路一并计入。
 */
export function classifyMaximumEdges(leftIds: string[], rightIds: string[], edges: Edge[]): Classification {
  const adjacency: Adjacency = new Map(leftIds.map(left => [left, []]))
  for (const [left, right] of edges) adjacency.get(left)!.push(right)

  const { pairLeft, pairRight, size } = hopcroftKarp(leftIds, adjacency)
  const nodes = [...leftIds, ...rightIds]
  const arcs = new Map<string, string[]>(nodes.map(node => [node, []]))
  for (const [left, right] of edges) {
    if (pairLeft.get(left) === right) arcs.get(right)!.push(left)
    else arcs.get(left)!.push(right)
  }

  const component = tarjan(nodes, arcs)
  const freeLeft = leftIds.filter(left => !pairLeft.has(left))
  const freeRight = rightIds.filter(right => !pairRight.has(right))
  const reachableFromFreeLeft = reachable(freeLeft, arcs)
  const canReachFreeRight = reachable(freeRight, reverse(arcs))

  const roles = new Map<string, EdgeRole>()
  for (const [left, right] of edges) {
    const key = edgeKey(left, right)
    if (pairLeft.get(left) === right) {
      const locked =
        component.get(left) !== component.get(right) &&
        !reachableFromFreeLeft.has(left) &&
        !canReachFreeRight.has(left)
      roles.set(key, locked ? 'mandatory' : 'optional')
    } else {
      const allowed =
        component.get(left) === component.get(right) ||
        reachableFromFreeLeft.has(left) ||
        canReachFreeRight.has(right)
      roles.set(key, allowed ? 'optional' : 'blocked')
    }
  }
  return { size, pairLeft, pairRight, roles }
}

/** 暴力 oracle：逐条边删边/强制纳入，测试中与 SCC 分类互相印证。 */
export function oracleClassify(leftIds: string[], rightIds: string[], edges: Edge[]) {
  const maximum = kuhnSize(leftIds, edges)
  const roles = new Map<string, EdgeRole>()
  for (const [left, right] of edges) {
    const without = edges.filter(edge => edge[0] !== left || edge[1] !== right)
    if (kuhnSize(leftIds, without) < maximum) {
      roles.set(edgeKey(left, right), 'mandatory')
      continue
    }
    const forced = edges.filter(
      ([otherLeft, otherRight]) =>
        (otherLeft === left && otherRight === right) ||
        (otherLeft !== left && otherRight !== right),
    )
    roles.set(edgeKey(left, right), kuhnSize(leftIds, forced) === maximum ? 'optional' : 'blocked')
  }
  return { size: maximum, roles }
}

/** 枚举小规模图的全部最大匹配，返回所有最大匹配的交集边（测试用）。 */
export function enumerateMaximumMatchings(leftIds: string[], edges: Edge[]) {
  const adjacency = new Map<string, string[]>()
  for (const [left, right] of edges) {
    const list = adjacency.get(left) ?? []
    list.push(right)
    adjacency.set(left, list)
  }
  const maximum = kuhnSize(leftIds, edges)
  const matchings: string[][] = []
  const chosen: string[] = []
  const usedRight = new Set<string>()

  const dfs = (index: number) => {
    if (index === leftIds.length) {
      if (chosen.length === maximum) matchings.push([...chosen])
      return
    }
    const left = leftIds[index]
    dfs(index + 1)
    for (const right of adjacency.get(left) ?? []) {
      if (usedRight.has(right)) continue
      usedRight.add(right)
      chosen.push(edgeKey(left, right))
      dfs(index + 1)
      chosen.pop()
      usedRight.delete(right)
    }
  }
  dfs(0)

  const intersection = new Set<string>()
  if (matchings.length) {
    for (const key of matchings[0]) {
      if (matchings.every(matching => matching.includes(key))) intersection.add(key)
    }
  }
  return { maximum, matchings, intersection }
}
