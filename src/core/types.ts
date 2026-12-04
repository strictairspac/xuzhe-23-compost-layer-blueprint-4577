export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; result: Result }
export type Handoff = { runId: string; at: string; note: string }

/** 收班称量对账：凭证辨不清料号时为待核对，不参与配对。 */
export type SignedVoucher = {
  id: string
  material: string
  weightGrams: number
  signedAt: string
  status: 'active' | 'pending'
  note: string
}
export type WeighingStatus = 'active' | 'inactive'
export type ReconcileWeighing = {
  id: string
  material: string
  weightGrams: number
  measuredAt: string
  late: boolean
  status: WeighingStatus
  note: string
}
export type PairSource = 'auto' | 'manual'
export type PairDropReason = 'record-missing' | 'voucher-pending' | 'weighing-inactive' | 'edge-gone'
export type ReconcilePair = {
  voucherId: string
  weighingId: string
  source: PairSource
  confirmedAt: string
}
export type ReconcileState = {
  vouchers: SignedVoucher[]
  weighings: ReconcileWeighing[]
  pairs: ReconcilePair[]
  drops: { pair: ReconcilePair; reason: PairDropReason; at: string }[]
}

export type State = { items: Item[]; runs: Snapshot[]; handoffs: Handoff[]; role: Role; reconcile: ReconcileState }
