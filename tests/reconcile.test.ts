import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyMaximumEdges,
  edgeKey,
  enumerateMaximumMatchings,
  hopcroftKarp,
  kuhnSize,
  oracleClassify,
} from '../src/domain/reconcile/matching.ts'
import { reconcile, WEIGHT_TOLERANCE_GRAMS } from '../src/domain/reconcile/engine.ts'
import type { ReconcilePair, ReconcileWeighing, SignedVoucher } from '../src/core/types.ts'

// —— 基础图：左 L0..L3，右 R0..R3 ——
const left = ['L0', 'L1', 'L2', 'L3']
const right = ['R0', 'R1', 'R2', 'R3']

test('Hopcroft–Karp 与 Kuhn 给出相同的最大匹配规模', () => {
  const edges: [string, string][] = [
    ['L0', 'R0'], ['L0', 'R1'], ['L1', 'R0'], ['L1', 'R2'],
    ['L2', 'R1'], ['L2', 'R3'], ['L3', 'R2'], ['L3', 'R3'],
  ]
  const adjacency = new Map(left.map(id => [id, [] as string[]]))
  for (const [l, r] of edges) adjacency.get(l)!.push(r)
  assert.equal(hopcroftKarp(left, adjacency).size, kuhnSize(left, edges))
  assert.equal(hopcroftKarp(left, adjacency).size, 4)
})

test('完全歧义图没有强制边，所有边都属于某个最大匹配', () => {
  // 两左两右完全二部图：最大匹配 2 种，无公共边
  const edges: [string, string][] = [
    ['L0', 'R0'], ['L0', 'R1'], ['L1', 'R0'], ['L1', 'R1'],
  ]
  const result = classifyMaximumEdges(['L0', 'L1'], ['R0', 'R1'], edges)
  assert.equal(result.size, 2)
  assert.deepEqual([...result.roles.values()].sort(), ['optional', 'optional', 'optional', 'optional'])
  const enumeration = enumerateMaximumMatchings(['L0', 'L1'], edges)
  assert.equal(enumeration.matchings.length, 2)
  assert.equal(enumeration.intersection.size, 0)
})

test('一对一唯一可配边被判定为强制边', () => {
  const edges: [string, string][] = [['L0', 'R0'], ['L1', 'R1']]
  const result = classifyMaximumEdges(['L0', 'L1'], ['R0', 'R1'], edges)
  assert.equal(result.size, 2)
  assert.equal(result.roles.get(edgeKey('L0', 'R0')), 'mandatory')
  assert.equal(result.roles.get(edgeKey('L1', 'R1')), 'mandatory')
})

test('路径图中挡住最大项的边被判定为 blocked', () => {
  // L0-R0, L0-R1, L1-R1：最大匹配 2（L0-R0 + L1-R1），L0-R1 是 blocked
  const edges: [string, string][] = [['L0', 'R0'], ['L0', 'R1'], ['L1', 'R1']]
  const result = classifyMaximumEdges(['L0', 'L1'], ['R0', 'R1'], edges)
  assert.equal(result.size, 2)
  assert.equal(result.roles.get(edgeKey('L0', 'R1')), 'blocked')
  assert.equal(result.roles.get(edgeKey('L0', 'R0')), 'mandatory')
  assert.equal(result.roles.get(edgeKey('L1', 'R1')), 'mandatory')
})

test('含自由右点的交替路：分类与暴力 oracle 一致', () => {
  // L0-R0, L1-R0, L1-R1：最大匹配 2，唯一最大匹配即 L0-R0 + L1-R1，故两端强制、L1-R0 被挡
  const edges: [string, string][] = [['L0', 'R0'], ['L1', 'R0'], ['L1', 'R1']]
  const result = classifyMaximumEdges(['L0', 'L1'], ['R0', 'R1'], edges)
  const oracle = oracleClassify(['L0', 'L1'], ['R0', 'R1'], edges)
  assert.equal(result.size, 2)
  for (const [key, role] of oracle.roles) assert.equal(result.roles.get(key), role)
  assert.equal(result.roles.get(edgeKey('L0', 'R0')), 'mandatory')
  assert.equal(result.roles.get(edgeKey('L1', 'R0')), 'blocked')
  assert.equal(result.roles.get(edgeKey('L1', 'R1')), 'mandatory')
})

test('自由左点交替路的分类与 oracle 一致', () => {
  // L0-R0, L0-R1, L1-R1：最大匹配 2，唯一最大匹配 L0-R0 + L1-R1；
  // L1 是自由左点，L0-R1 虽在交替路上但纳入它后只能配 1 项，故为 blocked。
  const edges: [string, string][] = [['L0', 'R0'], ['L0', 'R1'], ['L1', 'R1']]
  const result = classifyMaximumEdges(['L0', 'L1'], ['R0', 'R1'], edges)
  const oracle = oracleClassify(['L0', 'L1'], ['R0', 'R1'], edges)
  for (const [key, role] of oracle.roles) assert.equal(result.roles.get(key), role)
  assert.equal(result.roles.get(edgeKey('L0', 'R0')), 'mandatory')
  assert.equal(result.roles.get(edgeKey('L0', 'R1')), 'blocked')
  assert.equal(result.roles.get(edgeKey('L1', 'R1')), 'mandatory')
})

test('含可选边的 4 点环：强制边与可选边并存', () => {
  // L0-R0, L0-R1, L1-R0, L1-R1（K2,2）＋ L2-R2 强制边
  const edges: [string, string][] = [
    ['L0', 'R0'], ['L0', 'R1'], ['L1', 'R0'], ['L1', 'R1'], ['L2', 'R2'],
  ]
  const result = classifyMaximumEdges(['L0', 'L1', 'L2'], ['R0', 'R1', 'R2'], edges)
  assert.equal(result.size, 3)
  assert.equal(result.roles.get(edgeKey('L2', 'R2')), 'mandatory')
  for (const key of ['L0|R0', 'L0|R1', 'L1|R0', 'L1|R1']) {
    assert.equal(result.roles.get(key), 'optional')
  }
})

test('歧义二部图（含自由右点）只产生 optional，没有强制边', () => {
  // L0-R0, L1-R0：最大匹配 1，两条边都属于某个最大匹配
  const edges: [string, string][] = [['L0', 'R0'], ['L1', 'R0']]
  const result = classifyMaximumEdges(['L0', 'L1'], ['R0', 'R1'], edges)
  assert.equal(result.size, 1)
  assert.equal(result.roles.get(edgeKey('L0', 'R0')), 'optional')
  assert.equal(result.roles.get(edgeKey('L1', 'R0')), 'optional')
})

// —— 随机图：SCC 分类与暴力 oracle、枚举交集三方对账 ——
function mulberry(seed: number) {
  let value = seed
  return () => {
    value |= 0
    value = (value + 0x6d2b79f5) | 0
    let t = Math.imul(value ^ (value >>> 15), 1 | value)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('随机 200 张图：SCC 分类与暴力 oracle 完全一致', () => {
  const random = mulberry(20261204)
  const ids = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => prefix + index)
  for (let round = 0; round < 200; round++) {
    const leftCount = 1 + Math.floor(random() * 6)
    const rightCount = 1 + Math.floor(random() * 6)
    const lids = ids('L', leftCount)
    const rids = ids('R', rightCount)
    const edges: [string, string][] = []
    for (const l of lids) {
      for (const r of rids) {
        if (random() < 0.32) edges.push([l, r])
      }
    }
    if (!edges.length) continue
    const fast = classifyMaximumEdges(lids, rids, edges)
    const oracle = oracleClassify(lids, rids, edges)
    assert.equal(fast.size, oracle.size, `round ${round} 最大规模不一致`)
    for (const [key, role] of oracle.roles) {
      assert.equal(fast.roles.get(key), role, `round ${round} 边 ${key} 分类不一致`)
    }
    if (leftCount * rightCount <= 16) {
      const enumeration = enumerateMaximumMatchings(lids, edges)
      for (const [key, role] of fast.roles) {
        assert.equal(role === 'mandatory', enumeration.intersection.has(key), `round ${round} 强制边与枚举交集不一致：${key}`)
      }
    }
  }
})

// —— 引擎层：收班对账业务规则 ——
const baseTime = '2026-12-04T16:30:00+08:00'
function voucher(id: string, material: string, weightGrams: number, status: SignedVoucher['status'] = 'active'): SignedVoucher {
  return { id, material, weightGrams, signedAt: baseTime, status, note: '' }
}
function weighing(id: string, material: string, weightGrams: number, late = false, status: ReconcileWeighing['status'] = 'active'): ReconcileWeighing {
  return { id, material, weightGrams, measuredAt: baseTime, late, status, note: '' }
}

test('容差边界：相差 50 克可配，51 克不可配', () => {
  const vouchers = [voucher('V1', 'M', 1000)]
  const weighings = [weighing('W1', 'M', 1050), weighing('W2', 'M', 1051)]
  const result = reconcile(vouchers, weighings, [])
  assert.equal(WEIGHT_TOLERANCE_GRAMS, 50)
  assert.equal(result.report.maximum, 1)
  assert.equal(result.pairs.length, 1, '50 克边界上的边是强制边，自动确认')
  assert.equal(result.pairs[0].weighingId, 'W1')
  // 51 克的候选根本不进图
  assert.ok(!result.report.edges.some(edge => edge.weighingId === 'W2'))
})

test('不同料号即使质量相同也不可配', () => {
  const result = reconcile([voucher('V1', 'A', 1000)], [weighing('W1', 'B', 1000)], [])
  assert.equal(result.report.maximum, 0)
  assert.equal(result.report.edges.length, 0)
})

test('强制边自动确认，歧义三角全部留给带队员', () => {
  const vouchers = [voucher('V1', 'A', 1200), voucher('V2', 'A', 1225), voucher('V3', 'A', 1245)]
  const weighings = [weighing('W1', 'A', 1210), weighing('W2', 'A', 1232), weighing('W3', 'A', 1250)]
  const result = reconcile(vouchers, weighings, [])
  assert.equal(result.report.maximum, 3)
  assert.equal(result.pairs.length, 0)
  assert.ok(result.report.edges.every(edge => edge.role === 'optional'))

  const forced = reconcile([voucher('V4', 'B', 800)], [weighing('W4', 'B', 820)], [])
  assert.equal(forced.pairs.length, 1)
  assert.equal(forced.pairs[0].source, 'auto')
})

test('blocked 边不会被自动确认，最大项数仍可达', () => {
  // 路径图：V1-W1、V2-W1、V2-W2；最大匹配 2，V2-W1 纳入后只能配 1 项 → blocked
  const vouchers = [voucher('V1', 'D', 2100), voucher('V2', 'D', 2150)]
  const weighings = [weighing('W1', 'D', 2110), weighing('W2', 'D', 2160)]
  const result = reconcile(vouchers, weighings, [])
  assert.equal(result.report.maximum, 2)
  assert.equal(result.pairs.length, 2, '两条强制边自动确认')
  assert.ok(result.report.edges.some(edge => edge.role === 'blocked'))
})

test('带队员手选固定后，剩余部分重算仍保持最多项', () => {
  const vouchers = [
    voucher('V1', 'A', 1200), voucher('V2', 'A', 1225), voucher('V3', 'A', 1245),
    voucher('V4', 'B', 800), voucher('V5', 'C', 500),
  ]
  const weighings = [
    weighing('W1', 'A', 1210), weighing('W2', 'A', 1232), weighing('W3', 'A', 1250),
    weighing('W4', 'B', 820), weighing('W5', 'C', 550),
  ]
  // 未操作时：B、C 一对一强制自动确认；A 歧义三角全部留待手选
  const initial = reconcile(vouchers, weighings, [])
  assert.equal(initial.report.maximum, 5)
  assert.equal(initial.pairs.length, 2)
  assert.deepEqual(initial.pairs.map(pair => pair.voucherId).sort(), ['V4', 'V5'])

  const manual: ReconcilePair[] = [
    ...initial.pairs,
    { voucherId: 'V1', weighingId: 'W2', source: 'manual', confirmedAt: baseTime },
  ]
  const result = reconcile(vouchers, weighings, manual)
  assert.equal(result.report.maximum, 5, '手选后最大项数不减少')
  assert.equal(result.pairs.length, 3, '自动 2 + 手选 1')
  assert.ok(result.pairs.some(pair => pair.voucherId === 'V1' && pair.weighingId === 'W2' && pair.source === 'manual'))
  // 剩余 V2/V3 与 W1/W3 是 K2,2：两种最大配法，仍交给带队员，不能自动确认
  const residual = result.report.edges.filter(
    edge =>
      ['V2', 'V3'].includes(edge.voucherId) &&
      ['W1', 'W3'].includes(edge.weighingId) &&
      !result.pairs.some(pair => pair.voucherId === edge.voucherId && pair.weighingId === edge.weighingId),
  )
  assert.equal(residual.length, 4)
  assert.ok(residual.every(edge => edge.role === 'optional'))

  // 带队员再选一对后，最后一对成为唯一选择并自动确认，凑满最多项
  const secondManual: ReconcilePair[] = [
    ...result.pairs,
    { voucherId: 'V2', weighingId: 'W1', source: 'manual', confirmedAt: baseTime },
  ]
  const finalRound = reconcile(vouchers, weighings, secondManual)
  assert.equal(finalRound.pairs.length, 5)
  assert.ok(finalRound.pairs.some(pair => pair.voucherId === 'V3' && pair.weighingId === 'W3' && pair.source === 'auto'))
})

test('已确认项的其他候选保留为 blocked，页面可解释不可选原因', () => {
  const vouchers = [voucher('V1', 'A', 1200), voucher('V2', 'A', 1225)]
  const weighings = [weighing('W1', 'A', 1210), weighing('W2', 'A', 1232)]
  const manual: ReconcilePair[] = [{ voucherId: 'V1', weighingId: 'W1', source: 'manual', confirmedAt: baseTime }]
  const result = reconcile(vouchers, weighings, manual)
  assert.equal(result.report.maximum, 2)
  // V1-W2 与 V2-W1 都与已确认项共享端点，无法再纳入最大匹配，保留 blocked 视图
  assert.equal(result.report.edges.find(edge => edge.voucherId === 'V1' && edge.weighingId === 'W2')?.role, 'blocked')
  assert.equal(result.report.edges.find(edge => edge.voucherId === 'V2' && edge.weighingId === 'W1')?.role, 'blocked')
  // 剩余的 V2-W2 成为唯一选择，自动确认凑满最多项
  assert.equal(result.pairs.length, 2)
  assert.ok(result.pairs.some(pair => pair.voucherId === 'V2' && pair.weighingId === 'W2' && pair.source === 'auto'))
})

test('迟到实称补进来：已确认照旧，未确认的重算', () => {
  // 收班时 V1 与先到的 W1 一对一可配，自动确认；V2 暂无候选
  const vouchers = [voucher('V1', 'A', 1000), voucher('V2', 'B', 2000)]
  const firstWeighings = [weighing('W1', 'A', 1010)]
  const first = reconcile(vouchers, firstWeighings, [])
  assert.equal(first.report.maximum, 1)
  assert.equal(first.pairs.length, 1, '先到的实称与 V1 自动确认')
  assert.equal(first.pairs[0].voucherId, 'V1')
  const confirmed = first.pairs

  // 迟到的 B 料实称补入：V1-W1 照旧，V2 重算后配出第二对
  const lateWeighings = [...firstWeighings, weighing('W2', 'B', 2010, true)]
  const second = reconcile(vouchers, lateWeighings, confirmed)
  assert.equal(second.report.maximum, 2)
  assert.ok(second.pairs.some(pair => pair.voucherId === 'V1' && pair.weighingId === 'W1'))
  assert.ok(second.pairs.some(pair => pair.voucherId === 'V2' && pair.weighingId === 'W2'))
  assert.deepEqual(second.report.lateWeighingIds, ['W2'])
})

test('中断恢复：已确认配对原样恢复并继续求剩余最大匹配', () => {
  const vouchers = [voucher('V1', 'A', 1000), voucher('V2', 'A', 1040), voucher('V3', 'B', 2000)]
  const weighings = [weighing('W1', 'A', 1010), weighing('W2', 'A', 1035), weighing('W3', 'B', 2010)]
  const stored: ReconcilePair[] = [
    { voucherId: 'V1', weighingId: 'W2', source: 'manual', confirmedAt: baseTime },
    { voucherId: 'V3', weighingId: 'W3', source: 'auto', confirmedAt: '' },
  ]
  const result = reconcile(vouchers, weighings, stored)
  assert.deepEqual(result.pairs.filter(p => p.source === 'manual'), stored.filter(p => p.source === 'manual'))
  assert.equal(result.report.maximum, 3)
})

test('料号辨不清的凭证留待核对，不参与建图', () => {
  const vouchers = [voucher('V1', 'A', 1000), voucher('V2', '', 1000, 'pending')]
  const weighings = [weighing('W1', 'A', 1010), weighing('W2', 'A', 1005)]
  const result = reconcile(vouchers, weighings, [])
  assert.deepEqual(result.report.pendingVoucherIds, ['V2'])
  assert.deepEqual(result.report.activeVoucherIds, ['V1'])
  assert.equal(result.report.maximum, 1)
})

test('待核对凭证恢复后重新参与重算', () => {
  const vouchers = [voucher('V1', 'A', 1000), voucher('V2', 'A', 1005)]
  const weighings = [weighing('W1', 'A', 1010)]
  const pending = reconcile(vouchers.map(v => (v.id === 'V2' ? { ...v, status: 'pending' } : v)), weighings, [])
  assert.equal(pending.report.maximum, 1)
  const restored = reconcile(vouchers, weighings, pending.pairs)
  assert.equal(restored.report.maximum, 1)
  assert.equal(restored.report.pendingVoucherIds.length, 0)
})

test('容差被打破或记录停用时，已确认配对解确认并登记原因', () => {
  const vouchers = [voucher('V1', 'A', 1000)]
  const weighings = [weighing('W1', 'A', 1010)]
  const confirmed: ReconcilePair[] = [{ voucherId: 'V1', weighingId: 'W1', source: 'manual', confirmedAt: baseTime }]

  const widened = reconcile(vouchers, [weighing('W1', 'A', 1060)], confirmed)
  assert.equal(widened.pairs.length, 0)
  assert.equal(widened.report.dropped[0]?.reason, 'edge-gone')

  const stopped = reconcile(vouchers, [{ ...weighings[0], status: 'inactive' }], confirmed)
  assert.equal(stopped.report.dropped[0]?.reason, 'weighing-inactive')

  const held = reconcile([{ ...vouchers[0], status: 'pending' }], weighings, confirmed)
  assert.equal(held.report.dropped[0]?.reason, 'voucher-pending')
})

test('停用的实称记录不进图，重新启用后回到重算', () => {
  const vouchers = [voucher('V1', 'A', 1000)]
  const inactive = reconcile(vouchers, [weighing('W1', 'A', 1010, false, 'inactive')], [])
  assert.equal(inactive.report.edges.length, 0)
  const active = reconcile(vouchers, [weighing('W1', 'A', 1010)], [])
  assert.equal(active.report.maximum, 1)
})
