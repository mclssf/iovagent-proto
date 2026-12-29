import type { Dashboard } from '../boss/types'
import { money, numberText, percent } from '../fleet/periods'

export const questions = ['昨天赚了多少', '看看钱花在了哪里', '车队运营日报']

export function reportAnswer(question: string, data: Dashboard) {
  const { summary: s, reimbursements, reviews } = data
  switch (question) {
    case questions[0]:
      return `昨日收入 ${money(s.income)}，成本 ${money(s.cost)}，毛利 ${money(s.grossProfit)}，毛利率 ${percent(s.grossMargin)}。`
    case questions[1]: {
      const largest = reimbursements.largestCategory
      const detail = largest ? `最大报销项为${largest.name}，金额 ${money(largest.amount)}。` : ''
      return `昨日成本 ${money(s.cost)}。报销共 ${reimbursements.count} 笔，合计 ${money(reimbursements.totalAmount)}。${detail}`
    }
    case '查看昨日车队日报':
    case questions[2]:
      return `昨日运单 ${numberText(s.waybillCount)} 单，净重 ${numberText(s.netTons)} 吨，毛利 ${money(s.grossProfit)}。当前有 ${reviews.waybills.pendingCount} 笔运单和 ${reviews.reimbursements.pendingCount} 笔报销待审。`
    default:
      return '目前支持查询昨日毛利、支出和车队运营日报，请选择上方的快捷问题。'
  }
}
