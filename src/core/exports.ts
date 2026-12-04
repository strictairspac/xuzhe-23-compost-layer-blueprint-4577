import type { Handoff, ReconcileState, Snapshot } from './types'
import { meta } from './workspace'

function downloadJson(file: string, payload: unknown) {
  const text = JSON.stringify(payload, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), { href: url, download: file })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportHandoff(run: Snapshot, handoff?: Handoff) {
  downloadJson(meta.slug + '-' + run.id.slice(0, 8) + '.json', { workspace: meta.title, run, handoff: handoff ?? null })
}

export function exportReconcile(reconcile: ReconcileState, extra: { maximum: number }) {
  downloadJson(meta.slug + '-reconcile-' + new Date().toISOString().slice(0, 10) + '.json', {
    workspace: meta.title,
    exportedAt: new Date().toISOString(),
    ...extra,
    reconcile,
  })
}
