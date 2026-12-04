import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import { seedReconcile } from '../domain/reconcile/seed'
import { reconcile } from '../domain/reconcile/engine'
import type {
  Item,
  Parameters,
  ReconcilePair,
  ReconcileState,
  ReconcileWeighing,
  Role,
  SignedVoucher,
  Snapshot,
  State,
} from './types'

type DraftVoucher = { material: string; weightGrams: number; note: string }
type DraftWeighing = { material: string; weightGrams: number; late: boolean; note: string }

export function createWorkspace() {
  const boot: State = readState() ?? {
    items: structuredClone(seedRecords),
    runs: [],
    handoffs: [],
    role: 'operator',
    reconcile: structuredClone(seedReconcile),
  }
  // 打开即重算：强制边自动确认立即可见；已确认配对从浏览器存储中原样恢复。
  const bootResult = reconcile(boot.reconcile.vouchers, boot.reconcile.weighings, boot.reconcile.pairs)
  let current: State = {
    ...boot,
    reconcile: {
      ...boot.reconcile,
      pairs: bootResult.pairs,
      drops: [...boot.reconcile.drops, ...bootResult.report.dropped.map(item => ({
        pair: item.pair, reason: item.reason, at: new Date().toISOString(),
      }))],
    },
  }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  /** 重算对账：已确认的照旧，未确认的按最新数据重新配；自动确认每种配法都有的边。 */
  function recompute(base: State): State {
    const { pairs, report } = reconcile(base.reconcile.vouchers, base.reconcile.weighings, base.reconcile.pairs)
    const drops = [
      ...base.reconcile.drops,
      ...report.dropped.map(item => ({ pair: item.pair, reason: item.reason, at: new Date().toISOString() })),
    ]
    return { ...base, reconcile: { ...base.reconcile, pairs, drops } }
  }

  function commitReconcile(reconcileState: ReconcileState) {
    return commit(recompute({ ...current, reconcile: reconcileState }))
  }

  function findEdge(vouchers: SignedVoucher[], weighings: ReconcileWeighing[], voucherId: string, weighingId: string) {
    const voucher = vouchers.find(item => item.id === voucherId)
    const weighing = weighings.find(item => item.id === weighingId)
    if (!voucher || !weighing || voucher.status === 'pending' || weighing.status === 'inactive') return
    if (voucher.material !== weighing.material) return
    if (Math.abs(voucher.weightGrams - weighing.weightGrams) > 50) return
    return { voucher, weighing }
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          result: evaluate(items, parameters),
        }
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },

    // —— 收班称量对账 ——
    addVoucher(draft: DraftVoucher) {
      if (current.role !== 'operator') return '仅录入员可登记已签凭证。'
      const material = draft.material.trim()
      if (!material) return '请填写凭证料号；辨不清时请直接标记为待核对。'
      if (!Number.isFinite(draft.weightGrams) || draft.weightGrams <= 0) return '请填写大于 0 的凭证称量（克）。'
      const voucher: SignedVoucher = {
        id: crypto.randomUUID(),
        material,
        weightGrams: Math.round(draft.weightGrams),
        signedAt: new Date().toISOString(),
        status: 'active',
        note: draft.note.trim(),
      }
      return commitReconcile({ ...current.reconcile, vouchers: [...current.reconcile.vouchers, voucher] })
    },
    markVoucherPending(id: string, pending: boolean) {
      if (current.role !== 'operator' && current.role !== 'reviewer') return '当前身份无权修改凭证状态。'
      return commitReconcile({
        ...current.reconcile,
        vouchers: current.reconcile.vouchers.map(item => item.id === id ? { ...item, status: pending ? 'pending' : 'active' } : item),
      })
    },
    removeVoucher(id: string) {
      if (current.role !== 'operator') return '仅录入员可删除凭证。'
      return commitReconcile({ ...current.reconcile, vouchers: current.reconcile.vouchers.filter(item => item.id !== id) })
    },
    addWeighing(draft: DraftWeighing) {
      if (current.role !== 'operator') return '仅录入员可补录现场实称。'
      const material = draft.material.trim()
      if (!material) return '请填写实称料号。'
      if (!Number.isFinite(draft.weightGrams) || draft.weightGrams <= 0) return '请填写大于 0 的实称质量（克）。'
      const weighing: ReconcileWeighing = {
        id: crypto.randomUUID(),
        material,
        weightGrams: Math.round(draft.weightGrams),
        measuredAt: new Date().toISOString(),
        late: draft.late,
        status: 'active',
        note: draft.note.trim(),
      }
      return commitReconcile({ ...current.reconcile, weighings: [...current.reconcile.weighings, weighing] })
    },
    setWeighingStatus(id: string, status: ReconcileWeighing['status']) {
      if (current.role !== 'operator' && current.role !== 'reviewer') return '当前身份无权修改实称状态。'
      return commitReconcile({
        ...current.reconcile,
        weighings: current.reconcile.weighings.map(item => item.id === id ? { ...item, status } : item),
      })
    },
    removeWeighing(id: string) {
      if (current.role !== 'operator') return '仅录入员可删除实称记录。'
      return commitReconcile({ ...current.reconcile, weighings: current.reconcile.weighings.filter(item => item.id !== id) })
    },
    /** 带队员手选确认；仅当该候选仍属于某个最大匹配（能配到最多项）时允许。 */
    confirmPair(voucherId: string, weighingId: string) {
      if (current.role !== 'reviewer') return '请切换到复核员（带队员）后确认配对。'
      const found = findEdge(current.reconcile.vouchers, current.reconcile.weighings, voucherId, weighingId)
      if (!found) return '这两项不满足同班同料号、相差不超过 50 克的可配条件。'
      const { report } = reconcile(current.reconcile.vouchers, current.reconcile.weighings, current.reconcile.pairs)
      const edge = report.edges.find(item => item.voucherId === voucherId && item.weighingId === weighingId)
      if (!edge) return '该候选无法参与当前配对。'
      if (edge.role === 'blocked') return '确认这对会凑不出最多项，请改选其他候选。'
      if (current.reconcile.pairs.some(pair => pair.voucherId === voucherId || pair.weighingId === weighingId)) return '其中一项已经确认过配对。'
      const pair: ReconcilePair = { voucherId, weighingId, source: 'manual', confirmedAt: new Date().toISOString() }
      return commitReconcile({ ...current.reconcile, pairs: [...current.reconcile.pairs, pair] })
    },
    /** 带队员撤销自己的选择；自动确认边由规则生成，不单独撤销。 */
    unconfirmPair(voucherId: string, weighingId: string) {
      if (current.role !== 'reviewer') return '请切换到复核员（带队员）后操作。'
      const pair = current.reconcile.pairs.find(item => item.voucherId === voucherId && item.weighingId === weighingId)
      if (!pair) return '这对尚未确认。'
      if (pair.source === 'auto') return '自动确认的配对由容差规则生成，不能单独撤销；请先调整原始记录。'
      return commitReconcile({
        ...current.reconcile,
        pairs: current.reconcile.pairs.filter(item => item.voucherId !== voucherId || item.weighingId !== weighingId),
      })
    },
    recomputeNow() {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      return commit(recompute(current))
    },
    clearDrops() {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      return commit({ ...current, reconcile: { ...current.reconcile, drops: [] } })
    },
  }
}

export const workspace = createWorkspace()
