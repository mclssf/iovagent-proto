import type { Period, PeriodType } from '../boss/types'

export const periods = {
  DAY: { unit: '日', count: 30, picker: '日期', trend: '近 7 日运单', recent: ['昨日', '前天'] },
  WEEK: { unit: '周', count: 12, picker: '周', trend: '当周每日运单', recent: ['上周', '上上周'] },
  MONTH: { unit: '月', count: 13, picker: '月份', trend: '当月分段运单', recent: ['上月', '上上月'] },
}

const day = 86400000
const iso = (date: Date) => date.toISOString().slice(0, 10)
const md = (date: Date) => date.getUTCMonth() + 1 + '.' + iso(date).slice(8)
export const numberText = (value: number) => value.toLocaleString('zh-CN')
export const money = (value: number) => '¥' + value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
export const compact = (n: number) => (n >= 10000 ? (n / 10000).toFixed(1) + '万' : numberText(n))
export const percent = (rate: number | null) => rate == null ? '—' : (rate * 100).toFixed(1) + '%'
export const timestamp = (value: string) => value.slice(0, 16).replace('T', ' ')

export function periodTitle(period: Period) {
  const start = new Date(period.startDate)
  const end = new Date(period.endDate)
  if (period.type === 'MONTH') return yearMonth(start)
  if (period.type === 'WEEK') return md(start) + ' ~ ' + md(end)
  return (start.getUTCMonth() + 1) + '月' + start.getUTCDate() + '日 周' + '日一二三四五六'[start.getUTCDay()]
}

// 仅快捷选择需要生成日期。按上海日期取最近已结束的自然周期，翻页始终使用服务端锚点。
export function recentPeriods(type: PeriodType, today = new Date(Date.now() + 8 * 3600000)) {
  const year = today.getUTCFullYear()
  const month = today.getUTCMonth()
  const week = type === 'WEEK'
  const monthly = type === 'MONTH'
  const start = Date.UTC(year, month, today.getUTCDate() - (week ? (today.getUTCDay() + 6) % 7 : 0))
  const offset = (n: number) => new Date(monthly ? Date.UTC(year, month - n, 1) : start - n * day * (week ? 7 : 1))
  return Array.from({ length: periods[type].count }, (_, i) => {
    const from = offset(i + 1)
    const end = new Date(offset(i).getTime() - day)
    const label = monthly ? yearMonth(from) : week ? md(from) + '~' + md(end) : md(from)
    return { date: iso(from), label, sub: periods[type].recent[i] || (i + 1) + ({ DAY: '天', WEEK: '周', MONTH: '个月' }[type]) + '前' }
  })
}

function yearMonth(date: Date) {
  return date.getUTCFullYear() + '年' + (date.getUTCMonth() + 1) + '月'
}
