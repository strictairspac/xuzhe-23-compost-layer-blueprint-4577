<script setup lang="ts">
import { computed, ref } from 'vue'
import { useWorkspace, workspace } from '../store'
import { reconcile, WEIGHT_TOLERANCE_GRAMS } from '../domain/reconcile/engine'
import { exportReconcile } from '../core/exports'
import { rowTime } from '../core/workspace'
import type { PairDropReason, ReconcileWeighing, SignedVoucher } from '../core/types'
import SectionHead from './SectionHead.vue'

const app = useWorkspace()
const state = computed(() => app.state.reconcile)
const result = computed(() => reconcile(state.value.vouchers, state.value.weighings, state.value.pairs))
const report = computed(() => result.value.report)

const voucherMap = computed(() => new Map(state.value.vouchers.map(item => [item.id, item])))
const weighingMap = computed(() => new Map(state.value.weighings.map(item => [item.id, item])))

const voucherDraft = ref({ material: '', weightGrams: '' as number | string, note: '' })
const weighingDraft = ref({ material: '', weightGrams: '' as number | string, late: false, note: '' })
const feedback = ref('')

const dropLabels: Record<PairDropReason, string> = {
  'record-missing': '原始记录已被删除',
  'voucher-pending': '凭证转为待核对',
  'weighing-inactive': '实称记录已停用',
  'edge-gone': '同料号或 50 克容差条件不再成立',
}

const summary = computed(() => {
  const auto = state.value.pairs.filter(pair => pair.source === 'auto').length
  const manual = state.value.pairs.filter(pair => pair.source === 'manual').length
  const pendingVouchers = state.value.vouchers.filter(item => item.status === 'pending').length
  const unmatchedVouchers = report.value.activeVoucherIds.filter(
    id => !state.value.pairs.some(pair => pair.voucherId === id),
  ).length
  return { auto, manual, pendingVouchers, unmatchedVouchers }
})

const candidateRows = computed(() =>
  report.value.edges
    .map(edge => {
      const confirmed = state.value.pairs.find(
        pair => pair.voucherId === edge.voucherId && pair.weighingId === edge.weighingId,
      )
      return { ...edge, confirmed }
    })
    .sort((a, b) => {
      const order = { mandatory: 0, optional: 1, blocked: 2 }
      if (order[a.role] !== order[b.role]) return order[a.role] - order[b.role]
      return a.diffGrams - b.diffGrams
    }),
)

function voucherName(id: string) {
  return voucherMap.value.get(id)?.material ?? '已删除凭证'
}

function run(action: () => string) {
  feedback.value = action()
}
function addVoucher() {
  run(() =>
    workspace.addVoucher({
      material: voucherDraft.value.material,
      weightGrams: Number(voucherDraft.value.weightGrams),
      note: voucherDraft.value.note,
    }),
  )
  if (!feedback.value) voucherDraft.value = { material: '', weightGrams: '', note: '' }
}
function addWeighing() {
  run(() =>
    workspace.addWeighing({
      material: weighingDraft.value.material,
      weightGrams: Number(weighingDraft.value.weightGrams),
      late: weighingDraft.value.late,
      note: weighingDraft.value.note,
    }),
  )
  if (!feedback.value) weighingDraft.value = { material: '', weightGrams: '', late: false, note: '' }
}
function togglePending(voucher: SignedVoucher) {
  run(() => workspace.markVoucherPending(voucher.id, voucher.status !== 'pending'))
}
function toggleWeighing(weighing: ReconcileWeighing) {
  run(() => workspace.setWeighingStatus(weighing.id, weighing.status === 'active' ? 'inactive' : 'active'))
}
function confirmPair(voucherId: string, weighingId: string) {
  run(() => workspace.confirmPair(voucherId, weighingId))
}
function unconfirmPair(voucherId: string, weighingId: string) {
  run(() => workspace.unconfirmPair(voucherId, weighingId))
}
function exportBoard() {
  exportReconcile(state.value, { maximum: report.value.maximum })
}

const canEdit = computed(() => app.state.role === 'operator')
const canReview = computed(() => app.state.role === 'reviewer')
</script>

<template>
  <div class="reconcile">
    <SectionHead
      title="收班称量对账"
      hint="已签凭证与现场实称一对一配：同班同料号、相差不超过 50 克；系统始终保持能配到最多项，每种配法都有的配对自动确认，其余由带队员选。"
    >
      <div class="actions">
        <AppButton :disabled="app.state.role === 'reader'" @click="run(() => workspace.recomputeNow())">重新计算</AppButton>
        <AppButton :disabled="!state.pairs.length" @click="exportBoard">导出对账结果</AppButton>
      </div>
    </SectionHead>

    <div class="metrics" data-testid="reconcile-metrics">
      <div class="metric"><dt>最多可配项</dt><dd><strong>{{ report.maximum }}</strong><small>当前最大匹配规模</small></dd></div>
      <div class="metric"><dt>已确认</dt><dd><strong>{{ state.pairs.length }} / {{ report.maximum }}</strong><small>自动 {{ summary.auto }} · 手选 {{ summary.manual }}</small></dd></div>
      <div class="metric"><dt>待确认凭证</dt><dd><strong>{{ summary.unmatchedVouchers }}</strong><small>需带队员选择候选</small></dd></div>
      <div class="metric"><dt>待核对凭证</dt><dd><strong>{{ summary.pendingVouchers }}</strong><small>料号辨不清，暂不参与</small></dd></div>
    </div>

    <p v-if="feedback" class="feedback" role="alert">{{ feedback }}</p>

    <div class="reconcile-grid">
      <section class="panel">
        <div class="actions"><h2>候选配对</h2><StatusPill tone="good">容差 {{ WEIGHT_TOLERANCE_GRAMS }} 克（含边界）</StatusPill></div>
        <div class="table-scroll">
          <table aria-label="候选配对">
            <thead><tr><th>凭证</th><th>实称</th><th>料号</th><th>差值</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              <tr v-for="row in candidateRows" :key="row.voucherId + '|' + row.weighingId">
                <td>{{ row.voucherId }} <small>{{ voucherMap.get(row.voucherId)?.weightGrams }}g</small></td>
                <td>{{ row.weighingId }} <small>{{ weighingMap.get(row.weighingId)?.weightGrams }}g</small></td>
                <td>{{ voucherName(row.voucherId) }}</td>
                <td :class="{ 'diff-warn': row.diffGrams === WEIGHT_TOLERANCE_GRAMS }">{{ row.diffGrams }}g</td>
                <td>
                  <StatusPill v-if="row.confirmed" :tone="row.confirmed.source === 'auto' ? 'good' : 'neutral'">
                    {{ row.confirmed.source === 'auto' ? '自动确认' : '带队员确认' }}
                  </StatusPill>
                  <StatusPill v-else-if="row.role === 'mandatory'" tone="good">强制自动</StatusPill>
                  <StatusPill v-else-if="row.role === 'optional'" tone="warn">可选手选</StatusPill>
                  <StatusPill v-else tone="neutral">不可选（降项）</StatusPill>
                </td>
                <td>
                  <AppButton
                    v-if="!row.confirmed && row.role !== 'blocked'"
                    class="small-button"
                    :disabled="!canReview"
                    @click="confirmPair(row.voucherId, row.weighingId)"
                  >确认</AppButton>
                  <AppButton
                    v-else-if="row.confirmed?.source === 'manual'"
                    class="small-button"
                    :disabled="!canReview"
                    @click="unconfirmPair(row.voucherId, row.weighingId)"
                  >撤销</AppButton>
                  <span v-else class="muted">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="!candidateRows.length" class="empty">当前没有满足同料号且相差不超过 50 克的候选。</p>
        <p class="rule-note">“不可选”表示纳入这对后无法配到最多项；带队员确认时系统仍会拦截，保证最终配对数不减少。</p>
      </section>

      <div class="result-stack">
        <section class="panel">
          <h2>已确认配对</h2>
          <ul class="pair-list">
            <li v-for="pair in state.pairs" :key="pair.voucherId + '|' + pair.weighingId">
              <div>
                <strong>{{ pair.voucherId }} ↔ {{ pair.weighingId }}</strong>
                <small>{{ voucherName(pair.voucherId) }} · 差 {{ Math.abs((voucherMap.get(pair.voucherId)?.weightGrams ?? 0) - (weighingMap.get(pair.weighingId)?.weightGrams ?? 0)) }}g</small>
              </div>
              <StatusPill :tone="pair.source === 'auto' ? 'good' : 'neutral'">{{ pair.source === 'auto' ? '自动' : '手选' }}</StatusPill>
            </li>
          </ul>
          <p v-if="!state.pairs.length" class="empty">还没有确认的配对。</p>
        </section>

        <section class="panel">
          <div class="actions"><h2>待核对凭证</h2><StatusPill tone="warn">{{ summary.pendingVouchers }} 张</StatusPill></div>
          <ul class="record-list">
            <li v-for="voucher in state.vouchers.filter(item => item.status === 'pending')" :key="voucher.id">
              <div><strong>{{ voucher.id }} · {{ voucher.weightGrams }}g</strong><small>{{ voucher.note }} · {{ rowTime(voucher.signedAt) }}</small></div>
              <AppButton class="small-button" :disabled="!canReview && !canEdit" @click="togglePending(voucher)">核对完成</AppButton>
            </li>
          </ul>
          <p v-if="!summary.pendingVouchers" class="muted">没有待核对凭证。</p>
        </section>
      </div>
    </div>

    <div class="reconcile-grid">
      <section class="panel">
        <h2>已签凭证</h2>
        <div class="table-scroll">
          <table aria-label="已签凭证">
            <thead><tr><th>编号</th><th>料号</th><th>称量</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              <tr v-for="voucher in state.vouchers" :key="voucher.id">
                <td>{{ voucher.id }}</td>
                <td>{{ voucher.material || '— 辨不清 —' }}</td>
                <td>{{ voucher.weightGrams }}g</td>
                <td><StatusPill :tone="voucher.status === 'pending' ? 'warn' : 'good'">{{ voucher.status === 'pending' ? '待核对' : '可配' }}</StatusPill></td>
                <td class="row-actions">
                  <AppButton class="small-button" :disabled="!canReview && !canEdit" @click="togglePending(voucher)">
                    {{ voucher.status === 'pending' ? '恢复可配' : '留待核对' }}
                  </AppButton>
                  <AppButton class="small-button" :disabled="!canEdit" @click="run(() => workspace.removeVoucher(voucher.id))">删除</AppButton>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <form class="entry-form" @submit.prevent="addVoucher">
          <h3>补登凭证</h3>
          <div class="form-grid compact">
            <label class="field"><span>料号</span><input v-model="voucherDraft.material" placeholder="如 A-嫩草屑" :disabled="!canEdit" /></label>
            <label class="field"><span>凭证称量（克）</span><input v-model="voucherDraft.weightGrams" type="number" min="1" step="1" :disabled="!canEdit" /></label>
            <label class="field form-wide"><span>备注</span><input v-model="voucherDraft.note" :disabled="!canEdit" /></label>
          </div>
          <AppButton primary class="action-row" :disabled="!canEdit" type="submit">登记凭证</AppButton>
        </form>
      </section>

      <section class="panel">
        <h2>现场实称</h2>
        <div class="table-scroll">
          <table aria-label="现场实称">
            <thead><tr><th>编号</th><th>料号</th><th>实称</th><th>到岗</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              <tr v-for="weighing in state.weighings" :key="weighing.id" :class="{ 'late-row': weighing.late }">
                <td>{{ weighing.id }}</td>
                <td>{{ weighing.material }}</td>
                <td>{{ weighing.weightGrams }}g</td>
                <td><StatusPill :tone="weighing.late ? 'warn' : 'good'">{{ weighing.late ? '迟到补录' : '按时' }}</StatusPill></td>
                <td><StatusPill :tone="weighing.status === 'active' ? 'good' : 'neutral'">{{ weighing.status === 'active' ? '参与' : '停用' }}</StatusPill></td>
                <td class="row-actions">
                  <AppButton class="small-button" :disabled="!canReview && !canEdit" @click="toggleWeighing(weighing)">
                    {{ weighing.status === 'active' ? '停用' : '启用' }}
                  </AppButton>
                  <AppButton class="small-button" :disabled="!canEdit" @click="run(() => workspace.removeWeighing(weighing.id))">删除</AppButton>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <form class="entry-form" @submit.prevent="addWeighing">
          <h3>补录实称（含迟到）</h3>
          <div class="form-grid compact">
            <label class="field"><span>料号</span><input v-model="weighingDraft.material" placeholder="与凭证料号一致" :disabled="!canEdit" /></label>
            <label class="field"><span>现场实称（克）</span><input v-model="weighingDraft.weightGrams" type="number" min="1" step="1" :disabled="!canEdit" /></label>
            <label class="field form-wide checklist-inline"><input v-model="weighingDraft.late" type="checkbox" :disabled="!canEdit" /> <span>迟到记录（补进来后已确认照旧、未确认重算）</span></label>
            <label class="field form-wide"><span>备注</span><input v-model="weighingDraft.note" :disabled="!canEdit" /></label>
          </div>
          <AppButton primary class="action-row" :disabled="!canEdit" type="submit">补录实称</AppButton>
        </form>
      </section>
    </div>

    <section v-if="state.drops.length" class="panel">
      <div class="actions"><h2>重算失效记录</h2>
        <AppButton class="small-button" :disabled="app.state.role === 'reader'" @click="run(() => workspace.clearDrops())">清空记录</AppButton>
      </div>
      <ul class="record-list">
        <li v-for="(drop, index) in state.drops" :key="index">
          <div><strong>{{ drop.pair.voucherId }} ↔ {{ drop.pair.weighingId }}</strong><small>{{ dropLabels[drop.reason] }} · {{ rowTime(drop.at) }}</small></div>
          <StatusPill tone="warn">已解确认</StatusPill>
        </li>
      </ul>
    </section>
  </div>
</template>
