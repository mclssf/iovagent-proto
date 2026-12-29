import type { Dashboard } from '../boss/types'
import { percent } from './periods'

const colors = ['#5B9BFF', '#12B886', '#8B7CF6', '#FF9F43', '#22C1DC', '#F472B6', '#FBBF24', '#818CF8', '#A6B0C2']

function comparison(value: number, rate: number | null) {
  return {
    value,
    style: !rate ? '' : rate > 0 ? 'up' : 'down',
    text: rate == null ? '—' : rate === 0 ? '持平' : (rate > 0 ? '↑ ' : '↓ ') + percent(Math.abs(rate)),
  }
}

export function presentDashboard(result: Dashboard) {
  const { summary, reimbursements, waybillTrend, reviews } = result
  let offset = 0
  const fees = reimbursements.categories.map((fee, i) => {
    const length = Math.max(0, fee.share ?? 0) * 100
    const part = { ...fee, length, offset, color: colors[i % colors.length] }
    offset += length
    return part
  })
  const points = waybillTrend.points
  const step = 344 / Math.max(1, points.length)
  const max = Math.max(1, ...points.map(p => p.waybillCount)) * 1.2
  const maxTons = Math.max(1, ...points.map(p => p.netTons)) * 1.2
  const chart = points.map(({ startDate, endDate, waybillCount, netTons }, i) => ({
    label: startDate === endDate ? startDate.slice(5).replace('-', '.') : startDate.slice(8) + '–' + endDate.slice(8) + '日',
    orders: waybillCount,
    x: 8 + step * (i + 0.5),
    width: step * 0.6,
    y: 96 - (waybillCount / max) * 74,
    weightY: 96 - (netTons / maxTons) * 74,
    weightLabel: (netTons >= 1000 ? (netTons / 1000).toFixed(1) + 'k' : Number(netTons.toFixed(2))) + 't',
  }))

  return {
    ...result,
    orders: comparison(summary.waybillCount, summary.waybillCountChangeRate),
    tons: comparison(summary.netTons, summary.netTonsChangeRate),
    fees,
    chart,
    pending: [
      { label: '运单', ...reviews.waybills },
      { label: '报销', ...reviews.reimbursements },
    ],
  }
}
