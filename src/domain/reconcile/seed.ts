import type { ReconcileState } from '../../core/types'

// 收班对账演示资料：
// - 料号 A：三条凭证三条实称互差都在 50 克内，构成歧义三角，没有强制边，带队员手选。
// - 料号 B：一对一可配，强制自动确认。
// - 料号 C：差值正好 50 克（含边界）可配；再超 1 克的候选被规则挡掉。
// - 料号 D：含 blocked 边（纳入它就凑不出最多项）。
// - 凭证 V09 料号被油污遮住，留待核对。
// - W10 为迟到的实称记录，录入后参与重算。
export const seedReconcile: ReconcileState = {
  vouchers: [
    { id: 'V01', material: 'A-嫩草屑', weightGrams: 1200, signedAt: '2026-12-04T08:40:00+08:00', status: 'active', note: '上午方案第一袋' },
    { id: 'V02', material: 'A-嫩草屑', weightGrams: 1225, signedAt: '2026-12-04T08:42:00+08:00', status: 'active', note: '' },
    { id: 'V03', material: 'A-嫩草屑', weightGrams: 1245, signedAt: '2026-12-04T08:45:00+08:00', status: 'active', note: '' },
    { id: 'V04', material: 'B-碎纸屑', weightGrams: 830, signedAt: '2026-12-04T08:50:00+08:00', status: 'active', note: '干料分袋' },
    { id: 'V05', material: 'B-碎纸屑', weightGrams: 640, signedAt: '2026-12-04T08:52:00+08:00', status: 'active', note: '' },
    { id: 'V06', material: 'C-干叶屑', weightGrams: 500, signedAt: '2026-12-04T08:55:00+08:00', status: 'active', note: '边界核对样本' },
    { id: 'V07', material: 'D-菜叶青', weightGrams: 2100, signedAt: '2026-12-04T09:00:00+08:00', status: 'active', note: '' },
    { id: 'V08', material: 'D-菜叶青', weightGrams: 2150, signedAt: '2026-12-04T09:03:00+08:00', status: 'active', note: '' },
    { id: 'V09', material: '', weightGrams: 760, signedAt: '2026-12-04T09:06:00+08:00', status: 'pending', note: '凭证料号被油污遮住，待核对后再配' },
  ],
  weighings: [
    { id: 'W01', material: 'A-嫩草屑', weightGrams: 1210, measuredAt: '2026-12-04T16:20:00+08:00', late: false, status: 'active', note: '' },
    { id: 'W02', material: 'A-嫩草屑', weightGrams: 1232, measuredAt: '2026-12-04T16:22:00+08:00', late: false, status: 'active', note: '' },
    { id: 'W03', material: 'A-嫩草屑', weightGrams: 1250, measuredAt: '2026-12-04T16:25:00+08:00', late: false, status: 'active', note: '' },
    { id: 'W04', material: 'B-碎纸屑', weightGrams: 845, measuredAt: '2026-12-04T16:30:00+08:00', late: false, status: 'active', note: '' },
    { id: 'W05', material: 'B-碎纸屑', weightGrams: 625, measuredAt: '2026-12-04T16:32:00+08:00', late: false, status: 'active', note: '' },
    { id: 'W06', material: 'C-干叶屑', weightGrams: 550, measuredAt: '2026-12-04T16:36:00+08:00', late: false, status: 'active', note: '与凭证相差恰好 50 克' },
    { id: 'W07', material: 'C-干叶屑', weightGrams: 551, measuredAt: '2026-12-04T16:37:00+08:00', late: false, status: 'active', note: '相差 51 克，超出容差' },
    { id: 'W08', material: 'D-菜叶青', weightGrams: 2110, measuredAt: '2026-12-04T16:42:00+08:00', late: false, status: 'active', note: 'V07、V08 都可与它配' },
    { id: 'W09', material: 'D-菜叶青', weightGrams: 2160, measuredAt: '2026-12-04T16:44:00+08:00', late: false, status: 'active', note: '只能与 V08 配' },
    { id: 'W10', material: 'A-嫩草屑', weightGrams: 1220, measuredAt: '2026-12-04T17:05:00+08:00', late: true, status: 'inactive', note: '转运车晚到，收班后补称' },
  ],
  pairs: [],
  drops: [],
}
