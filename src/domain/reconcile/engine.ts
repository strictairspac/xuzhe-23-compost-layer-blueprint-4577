import { classifyMaximumEdges, edgeKey } from './matching.ts'
import type { EdgeRole } from './matching.ts'
import type { ReconcilePair, ReconcileWeighing, SignedVoucher, PairDropReason } from '../../core/types.ts'

/** 同班同料号、称量差不超过 50 克才可一对一配对。 */
export const WEIGHT_TOLERANCE_GRAMS = 50

export type EdgeView = {
  voucherId: string
  weighingId: string
  role: EdgeRole
  diffGrams: number
}

export type ReconcileReport = {
  maximum: number
  confirmedCount: number
  edges: EdgeView[]
  dropped: { pair: ReconcilePair; reason: PairDropReason }[]
  activeVoucherIds: string[]
  activeWeighingIds: string[]
  pendingVoucherIds: string[]
  lateWeighingIds: string[]
}

export type ReconcileResult = {
  pairs: ReconcilePair[]
  report: ReconcileReport
}

function buildEdges(vouchers: SignedVoucher[], weighings: ReconcileWeighing[]): {
  edges: [string, string][]
  diffs: Map<string, number>
  activeVoucherIds: string[]
  activeWeighingIds: string[]
} {
  const activeVouchers = vouchers.filter(voucher => voucher.status !== 'pending')
  const activeWeighings = weighings.filter(weighing => weighing.status !== 'inactive')
  const edges: [string, string][] = []
  const diffs = new Map<string, number>()
  for (const voucher of activeVouchers) {
    for (const weighing of activeWeighings) {
      if (voucher.material !== weighing.material) continue
      const diff = Math.abs(voucher.weightGrams - weighing.weightGrams)
      if (diff <= WEIGHT_TOLERANCE_GRAMS) {
        edges.push([voucher.id, weighing.id])
        diffs.set(edgeKey(voucher.id, weighing.id), diff)
      }
    }
  }
  return {
    edges,
    diffs,
    activeVoucherIds: activeVouchers.map(voucher => voucher.id),
    activeWeighingIds: activeWeighings.map(weighing => weighing.id),
  }
}

/**
 * 收班对账重算：
 * 1. 旧凭证辨不清料号的留待核对，不进图；停用的实称记录不进图。
 * 2. 已确认的配对照旧固定（若已不合法则解确认并登记原因）。
 * 3. 每轮对剩余图求最大匹配；每种最大配法都有的边自动确认，再固定后继续，
 *    直到没有新的强制边。全程保持“能配到最多项”。
 */
export function reconcile(
  vouchers: SignedVoucher[],
  weighings: ReconcileWeighing[],
  confirmed: ReconcilePair[],
): ReconcileResult {
  const { edges, diffs, activeVoucherIds, activeWeighingIds } = buildEdges(vouchers, weighings)
  const edgeExists = new Set(edges.map(([left, right]) => edgeKey(left, right)))

  const pairs: ReconcilePair[] = []
  const dropped: ReconcileReport['dropped'] = []
  const fixedVouchers = new Set<string>()
  const fixedWeighings = new Set<string>()

  // 已确认的照旧；条件不成立的解确认并说明原因。
  for (const pair of confirmed) {
    if (!vouchers.some(item => item.id === pair.voucherId) || !weighings.some(item => item.id === pair.weighingId)) {
      dropped.push({ pair, reason: 'record-missing' })
      continue
    }
    const voucher = vouchers.find(item => item.id === pair.voucherId)!
    const weighing = weighings.find(item => item.id === pair.weighingId)!
    if (voucher.status === 'pending') {
      dropped.push({ pair, reason: 'voucher-pending' })
      continue
    }
    if (weighing.status === 'inactive') {
      dropped.push({ pair, reason: 'weighing-inactive' })
      continue
    }
    if (!edgeExists.has(edgeKey(pair.voucherId, pair.weighingId))) {
      dropped.push({ pair, reason: 'edge-gone' })
      continue
    }
    pairs.push({ ...pair })
    fixedVouchers.add(pair.voucherId)
    fixedWeighings.add(pair.weighingId)
  }

  const edgeViews = new Map<string, EdgeView>()
  const confirmedKeys = new Set(pairs.map(pair => edgeKey(pair.voucherId, pair.weighingId)))
  for (const pair of pairs) {
    edgeViews.set(edgeKey(pair.voucherId, pair.weighingId), {
      voucherId: pair.voucherId,
      weighingId: pair.weighingId,
      role: 'mandatory',
      diffGrams: diffs.get(edgeKey(pair.voucherId, pair.weighingId))!,
    })
  }
  let maximum = pairs.length
  // 已确认两端之外的边才参与求最大匹配；与已确认项共享端点的边保留为 blocked 供页面解释。
  const edgeList: [string, string][] = []
  for (const edge of edges) {
    const [left, right] = edge
    const key = edgeKey(left, right)
    if (confirmedKeys.has(key)) continue
    if (fixedVouchers.has(left) || fixedWeighings.has(right)) {
      edgeViews.set(key, { voucherId: left, weighingId: right, role: 'blocked', diffGrams: diffs.get(key)! })
    } else {
      edgeList.push(edge)
    }
  }

  // 迭代固定强制边：固定后剩余图重新求最大匹配，保证最终仍是最大项数。
  for (;;) {
    const leftIds = [...new Set(edgeList.map(edge => edge[0]))]
    const rightIds = [...new Set(edgeList.map(edge => edge[1]))]
    const classification = classifyMaximumEdges(leftIds, rightIds, edgeList)
    maximum = pairs.length + classification.size

    // 每轮重算后覆盖剩余边的角色（上一轮的 optional/blocked 可能已变化）。
    for (const [key, role] of classification.roles) {
      const [voucherId, weighingId] = key.split('|')
      edgeViews.set(key, {
        voucherId,
        weighingId,
        role,
        diffGrams: diffs.get(key)!,
      })
    }

    const forcedKeys = edgeList
      .filter(([left, right]) => classification.roles.get(edgeKey(left, right)) === 'mandatory')
      .map(([left, right]) => edgeKey(left, right))
    if (!forcedKeys.length) break

    const forcedLefts = new Set<string>()
    const forcedRights = new Set<string>()
    for (const key of forcedKeys) {
      const [left, right] = key.split('|')
      forcedLefts.add(left)
      forcedRights.add(right)
      pairs.push({ voucherId: left, weighingId: right, source: 'auto', confirmedAt: '' })
      fixedVouchers.add(left)
      fixedWeighings.add(right)
    }

    for (let index = edgeList.length - 1; index >= 0; index--) {
      const [left, right] = edgeList[index]
      const key = edgeKey(left, right)
      if (forcedKeys.includes(key)) {
        // 强制边已进入 pairs，从候选视图移除。
        edgeViews.delete(key)
        edgeList.splice(index, 1)
      } else if (forcedLefts.has(left) || forcedRights.has(right)) {
        // 与强制边共享端点：永远进不了最大匹配，保留 blocked 视图解释原因。
        edgeViews.set(key, {
          voucherId: left,
          weighingId: right,
          role: 'blocked',
          diffGrams: diffs.get(key)!,
        })
        edgeList.splice(index, 1)
      }
    }
  }

  return {
    pairs,
    report: {
      maximum,
      confirmedCount: pairs.length,
      edges: [...edgeViews.values()].sort((a, b) =>
        a.voucherId === b.voucherId
          ? a.weighingId.localeCompare(b.weighingId)
          : a.voucherId.localeCompare(b.voucherId),
      ),
      dropped,
      activeVoucherIds,
      activeWeighingIds,
      pendingVoucherIds: vouchers.filter(voucher => voucher.status === 'pending').map(item => item.id),
      lateWeighingIds: weighings.filter(item => item.late).map(item => item.id),
    },
  }
}
