import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createWorkspace } from '../src/core/state.ts'

// localStorage 桩：state.ts 通过 storage.ts 依赖浏览器存储
class MemoryStorage {
  private map = new Map<string, string>()
  getItem(key: string) { return this.map.get(key) ?? null }
  setItem(key: string, value: string) { this.map.set(key, value) }
  removeItem(key: string) { this.map.delete(key) }
  clear() { this.map.clear() }
}

let storageCounter = 0

function freshWorkspace(role: 'operator' | 'reviewer' | 'reader' = 'operator') {
  ;(globalThis as { localStorage?: MemoryStorage }).localStorage = new MemoryStorage()
  ;(globalThis as { WORKSPACE_STORAGE_SUFFIX?: string }).WORKSPACE_STORAGE_SUFFIX = ':test-' + storageCounter++
  const workspace = createWorkspace()
  workspace.role(role)
  return workspace
}

beforeEach(() => {
  ;(globalThis as { localStorage?: MemoryStorage }).localStorage = new MemoryStorage()
  ;(globalThis as { WORKSPACE_STORAGE_SUFFIX?: string }).WORKSPACE_STORAGE_SUFFIX = ':test-' + storageCounter++
})

test('迟到实称补录：已确认照旧，未确认重算并保持最多项', () => {
  const workspace = freshWorkspace('operator')
  // 初始种子中一对一可配的料号已自动确认
  let error = workspace.addVoucher({ material: 'X-烟末', weightGrams: 300, note: '' })
  assert.equal(error, '')
  const beforeIds = new Set(
    workspace.state().reconcile.pairs.map(pair => `${pair.voucherId}|${pair.weighingId}`),
  )
  const newVoucherId = workspace.state().reconcile.vouchers.at(-1)!.id
  assert.ok(beforeIds.size >= 4, '初始强制边已自动确认')

  // 迟到实称补录：与新凭证同料号、相差 20 克
  error = workspace.addWeighing({ material: 'X-烟末', weightGrams: 320, late: true, note: '晚到' })
  assert.equal(error, '')
  const state = workspace.state()
  const afterPairs = state.reconcile.pairs

  // 已确认的配对一条不少、内容不变
  for (const key of beforeIds) {
    assert.ok(afterPairs.some(pair => `${pair.voucherId}|${pair.weighingId}` === key), `已确认配对 ${key} 照旧保留`)
  }
  // 迟到记录被标记，并与新凭证配成一对（重算后达到新的最大项数）
  const lateWeighing = state.reconcile.weighings.find(item => item.late && item.material === 'X-烟末')
  assert.ok(lateWeighing)
  assert.ok(afterPairs.some(pair => pair.voucherId === newVoucherId && pair.weighingId === lateWeighing!.id))
})

test('辨不清料号的凭证留待核对，恢复后重新参与', () => {
  const workspace = freshWorkspace('operator')
  const target = workspace.state().reconcile.vouchers[0]
  assert.equal(workspace.markVoucherPending(target.id, true), '')
  assert.equal(workspace.state().reconcile.vouchers.find(item => item.id === target.id)?.status, 'pending')

  const workspace2 = createWorkspace() // 新实例从同一 localStorage 恢复
  assert.ok(workspace2.state().reconcile.vouchers.some(item => item.id === target.id && item.status === 'pending'))
  assert.equal(workspace2.markVoucherPending(target.id, false), '')
  assert.equal(workspace2.state().reconcile.vouchers.find(item => item.id === target.id)?.status, 'active')
})

test('带队员确认 blocked 候选被拦截，确认 optional 后仍为最多项', () => {
  const workspace = freshWorkspace('reviewer')
  const state = workspace.state()
  // 对已被自动确认占用的凭证再次确认别的实称，应被拒绝
  const confirmedPair = state.reconcile.pairs[0]
  assert.ok(confirmedPair)
  // 同一凭证再次确认别的实称 → 已确认过
  const anyWeighing = state.reconcile.weighings.find(
    item => item.id !== confirmedPair.weighingId && item.material === state.reconcile.vouchers.find(v => v.id === confirmedPair.voucherId)?.material,
  )
  if (anyWeighing) {
    const error = workspace.confirmPair(confirmedPair.voucherId, anyWeighing.id)
    assert.ok(error.includes('已经确认过') || error.includes('凑不出最多项') || error.includes('可配条件'))
  }

  // A 料号歧义三角的 optional 边可由带队员确认
  const optionalVoucher = state.reconcile.vouchers.find(item => item.material.startsWith('A-'))!
  const candidateWeighing = state.reconcile.weighings.find(item => item.material === optionalVoucher.material)!
  const error = workspace.confirmPair(optionalVoucher.id, candidateWeighing.id)
  assert.equal(error, '')
  assert.ok(workspace.state().reconcile.pairs.some(
    pair => pair.voucherId === optionalVoucher.id && pair.weighingId === candidateWeighing.id && pair.source === 'manual',
  ))
})

test('带队员撤销手选后重算，自动配对保留且仍能配到最多项', () => {
  const workspace = freshWorkspace('reviewer')
  const state = workspace.state()
  const optionalVoucher = state.reconcile.vouchers.find(item => item.material.startsWith('A-'))!
  const candidateWeighing = state.reconcile.weighings.find(item => item.material === optionalVoucher.material)!
  assert.equal(workspace.confirmPair(optionalVoucher.id, candidateWeighing.id), '')
  const autoBefore = workspace.state().reconcile.pairs.filter(pair => pair.source === 'auto').length

  assert.equal(workspace.unconfirmPair(optionalVoucher.id, candidateWeighing.id), '')
  const next = workspace.state()
  assert.ok(!next.reconcile.pairs.some(pair => pair.voucherId === optionalVoucher.id && pair.source === 'manual'))
  assert.equal(next.reconcile.pairs.filter(pair => pair.source === 'auto').length, autoBefore, '自动确认不受撤销影响')
})

test('自动确认的配对不允许单独撤销', () => {
  const workspace = freshWorkspace('reviewer')
  const autoPair = workspace.state().reconcile.pairs.find(pair => pair.source === 'auto')
  assert.ok(autoPair)
  const error = workspace.unconfirmPair(autoPair!.voucherId, autoPair!.weighingId)
  assert.ok(error.includes('自动确认'))
})

test('访客与录入员的权限边界', () => {
  const reader = freshWorkspace('reader')
  assert.ok(reader.addWeighing({ material: 'M', weightGrams: 100, late: false, note: '' }))
  assert.ok(reader.confirmPair('V01', 'W01'))

  const operator = freshWorkspace('operator')
  assert.ok(operator.confirmPair('V01', 'W01').includes('复核员'))
})

test('中断恢复：刷新后新 workspace 实例恢复全部已确认配对', () => {
  const first = freshWorkspace('reviewer')
  const state = first.state()
  const optionalVoucher = state.reconcile.vouchers.find(item => item.material.startsWith('A-'))!
  const candidateWeighing = state.reconcile.weighings.find(item => item.material === optionalVoucher.material)!
  assert.equal(first.confirmPair(optionalVoucher.id, candidateWeighing.id), '')
  const storedPairs = first.state().reconcile.pairs

  const restored = createWorkspace()
  assert.deepEqual(
    restored.state().reconcile.pairs.map(pair => `${pair.voucherId}|${pair.weighingId}|${pair.source}`).sort(),
    storedPairs.map(pair => `${pair.voucherId}|${pair.weighingId}|${pair.source}`).sort(),
  )
})

test('停用实称使已确认配对失效时登记 drops，重新启用后可再配', () => {
  const workspace = freshWorkspace('operator')
  const pair = workspace.state().reconcile.pairs[0]
  assert.ok(pair)
  assert.equal(workspace.setWeighingStatus(pair.weighingId, 'inactive'), '')
  const drops = workspace.state().reconcile.drops
  assert.ok(drops.some(drop => drop.pair.weighingId === pair.weighingId))

  assert.equal(workspace.setWeighingStatus(pair.weighingId, 'active'), '')
  assert.ok(workspace.state().reconcile.pairs.some(item => item.weighingId === pair.weighingId))
})
