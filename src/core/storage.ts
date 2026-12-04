import { meta } from './workspace'
import type { ReconcileState, State } from './types'

function storageKey() {
  const suffix = (globalThis as { WORKSPACE_STORAGE_SUFFIX?: string }).WORKSPACE_STORAGE_SUFFIX ?? ''
  return meta.slug + ':workspace:v1' + suffix
}

function isReconcileShape(data: unknown): data is ReconcileState {
  if (!data || typeof data !== 'object') return false
  const value = data as Record<string, unknown>
  return Array.isArray(value.vouchers) && Array.isArray(value.weighings) && Array.isArray(value.pairs) && Array.isArray(value.drops)
}

export function readState(): State | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey()) ?? 'null')
    if (!data || !Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
    if (!['operator', 'reviewer', 'reader'].includes(data.role)) return
    if (!isReconcileShape(data.reconcile)) return
    return data
  } catch {
    return undefined
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(storageKey(), JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}
