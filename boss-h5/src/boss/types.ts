export interface BossUser {
  tenantId: number
  projects: { id: number; projectName: string }[]
}

export type PeriodType = 'DAY' | 'WEEK' | 'MONTH'
export interface DashboardQuery {
  periodType?: PeriodType
  anchorDate?: string
  projectId?: number
}

export interface Period {
  type: PeriodType
  startDate: string
  endDate: string
  comparisonStartDate: string
  comparisonEndDate: string
  previousAnchorDate: string | null
  nextAnchorDate: string | null
}

interface Fee {
  code: string
  name: string
  count: number
  amount: number
  share: number | null
}

interface Review {
  pendingCount: number
  overdueCount: number
  oldestPendingHours: number | null
  overdueThresholdHours: number
}

export interface Dashboard {
  period: Period
  summary: {
    waybillCount: number
    previousWaybillCount: number
    waybillCountChangeRate: number | null
    netTons: number
    previousNetTons: number
    netTonsChangeRate: number | null
    income: number
    cost: number
    grossProfit: number
    costRate: number | null
    grossMargin: number | null
  }
  reimbursements: {
    count: number
    totalAmount: number
    categories: Fee[]
    largestCategory: Fee | null
  }
  reviews: { waybills: Review; reimbursements: Review; asOf: string }
  waybillTrend: {
    startDate: string
    endDate: string
    totalWaybillCount: number
    totalNetTons: number
    averageWaybillCount: number
    averageUnit: 'DAY' | 'SEGMENT'
    points: { startDate: string; endDate: string; waybillCount: number; netTons: number }[]
  }
  insights: {
    code: string
    level: string
    title: string
    summary: string
    metrics: { label: string; value: string }[]
  }[]
  operatingTip: string | null
  generatedAt: string
}
