<script setup lang="ts">
import { computed, ref, onDeactivated } from 'vue'
import type { DashboardQuery, PeriodType } from '../boss/types'
import { useDashboard } from '../boss/useDashboard'
import { presentDashboard } from './dashboard'
import { compact, money, numberText, percent, periods, periodTitle, recentPeriods, timestamp } from './periods'

const { user, query, dashboard, loading, error, load } = useDashboard()
const data = computed(() => dashboard.value && presentDashboard(dashboard.value))
const type = computed(() => query.value.periodType ?? 'DAY')
const unit = computed(() => periods[type.value].unit)
const comparison = computed(() => '较前' + unit.value)
const picker = ref(false)
const activeFee = ref(-1)
const hovered = ref(-1)
const highlight = computed(() => (hovered.value < 0 ? activeFee.value : hovered.value))
const expanded = ref(new Set<string>())
const options = computed(() => picker.value ? recentPeriods(type.value) : [])
const selected = computed(() => data.value?.period)
const chart = computed(() => data.value?.chart ?? [])

function select(next: DashboardQuery) {
  picker.value = false
  activeFee.value = hovered.value = -1
  expanded.value.clear()
  void load(next)
}
function changePeriod(periodType: PeriodType, anchorDate?: string | null) {
  select({ projectId: query.value.projectId, periodType, anchorDate: anchorDate ?? undefined })
}
function changeProject(event: Event) {
  const id = (event.target as HTMLSelectElement).value
  select({ ...query.value, projectId: id ? Number(id) : undefined })
}
function toggle(name: string) {
  if (expanded.value.has(name)) expanded.value.delete(name)
  else expanded.value.add(name)
}
onDeactivated(() => {
  picker.value = false
})

const circumference = 2 * Math.PI * 56
</script>
<template>
  <div id="bossView" @click="picker = false" @keydown.esc="picker = false">
    <div class="hd">
      <h1>经营概览</h1>
      <select v-if="user" :value="query.projectId ?? ''" aria-label="选择项目" @change="changeProject">
        <option value="">全部项目</option>
        <option v-for="project in user.projects" :key="project.id" :value="project.id">
          {{ project.projectName }}
        </option>
      </select>
    </div>
    <div class="filterbar">
      <div class="tabs">
        <button v-for="(period, key) in periods" :key="key" :class="{ on: type === key }"
          :aria-pressed="type === key" @click="changePeriod(key)">
          {{ period.unit }}
        </button>
      </div>
      <div class="period">
        <button class="arw" aria-label="更早一期" :disabled="!selected?.previousAnchorDate"
          @click="changePeriod(type, selected?.previousAnchorDate)">‹</button>
        <button class="pmid" aria-label="快速选择周期" :aria-expanded="picker" @click.stop="picker = !picker">
          <span class="pt">{{ selected ? periodTitle(selected) : '选择' + periods[type].picker }}<span class="cv">▾</span></span>
          <span v-if="selected" class="pl">{{ selected.nextAnchorDate ? selected.startDate : periods[type].recent[0] }}</span>
        </button>
        <button class="arw" aria-label="更近一期" :disabled="!selected?.nextAnchorDate"
          @click="changePeriod(type, selected?.nextAnchorDate)">›</button>
      </div>
      <div v-if="picker" class="picker on" @click.stop>
        <div class="ph">
          <b>选择{{ periods[type].picker }}</b><span>{{ options.length }} 个可选周期</span>
        </div>
        <div class="pg">
          <button v-for="p in options" :key="p.date" class="pk-opt"
            :class="{ on: selected?.startDate === p.date }" @click="changePeriod(type, p.date)">
            <span class="a">{{ p.label }}</span><span class="b">{{ p.sub }}</span>
          </button>
        </div>
        <div v-if="selected" class="pf">完整自然{{ unit }} · {{ selected.startDate }} 至 {{ selected.endDate }}</div>
      </div>
    </div>
    <div v-if="loading" class="status" role="status">正在获取经营数据…</div>
    <div v-else-if="error" class="status" role="alert">
      {{ error }} <button @click="load()">重试</button>
    </div>
    <template v-else-if="data">
      <p v-if="!user?.projects.length" class="notice">暂无启用项目</p>
      <section class="sec">
        <div class="sec-h">
          <h2>核心数据</h2>
          <span class="more">{{ comparison }}</span>
        </div>
        <div class="kpis">
          <div class="kpi wide b">
            <div class="kcol">
              <div class="lb"><span class="ic">📦</span>运单数</div>
              <div class="val">{{ numberText(data.orders.value) }}<small>单</small></div>
              <div class="cmp">
                <span :class="data.orders.style">{{ data.orders.text }}</span>{{ comparison }}
              </div>
            </div>
            <div class="kcol">
              <div class="lb"><span class="ic">⚖️</span>总吨数</div>
              <div class="val">{{ numberText(data.tons.value) }}<small>吨</small></div>
              <div class="cmp">
                <span :class="data.tons.style">{{ data.tons.text }}</span>{{ comparison }}
              </div>
            </div>
          </div>
          <div class="kpi o">
            <div class="lb"><span class="ic">💸</span>总支出</div>
            <div class="val">{{ money(data.summary.cost) }}</div>
            <div class="cmp">占收入 {{ percent(data.summary.costRate) }}</div>
          </div>
          <div class="kpi g">
            <div class="lb"><span class="ic">📈</span>总收入</div>
            <div class="val">{{ money(data.summary.income) }}</div>
            <div class="cmp">毛利率 {{ percent(data.summary.grossMargin) }}</div>
          </div>
          <div class="kpi profit">
            <span>毛利</span><b>{{ money(data.summary.grossProfit) }}</b>
          </div>
        </div>
      </section>
      <section class="sec">
        <div class="sec-h">
          <h2>司机报销费用构成</h2>
          <span class="more">{{ data.reimbursements.count }} 笔 · {{ money(data.reimbursements.totalAmount) }}</span>
        </div>
        <div class="fee-card">
          <div v-if="data.fees.length" class="fee-wrap">
            <div class="ring">
              <svg viewBox="0 0 132 132" aria-hidden="true">
                <circle
                  v-for="(fee, i) in data.fees"
                  :key="fee.name"
                  cx="66"
                  cy="66"
                  r="56"
                  stroke-width="20"
                  fill="none"
                  :stroke="fee.color"
                  transform="rotate(-90 66 66)"
                  :stroke-dasharray="
                    highlight >= 0
                      ? highlight === i
                        ? undefined
                        : '0 352'
                      : (fee.length * circumference) / 100 + ' 352'
                  "
                  :stroke-dashoffset="highlight >= 0 ? 0 : (-fee.offset * circumference) / 100"
                />
              </svg>
              <div class="ring-in">
                <div class="n" :title="money(data.reimbursements.totalAmount)">¥{{ compact(data.reimbursements.totalAmount) }}</div>
                <div class="l">报销合计</div>
              </div>
            </div>
            <div class="fee-list" @pointerleave="hovered = -1">
              <button
                v-for="(fee, i) in data.fees"
                :key="fee.name"
                class="fee-item"
                :class="{ on: highlight === i }"
                :aria-pressed="activeFee === i"
                @pointerenter="$event.pointerType === 'mouse' && (hovered = i)"
                @click="activeFee = activeFee === i ? -1 : i"
              >
                <i :style="{ background: fee.color }" /><span class="nm">{{ fee.name }}</span
                ><span class="amt">{{ money(fee.amount) }}</span
                ><span class="pc">{{ percent(fee.share) }}</span>
              </button>
            </div>
          </div>
          <p v-else class="empty">本期暂无报销记录</p>
          <div v-if="data.reimbursements.largestCategory" class="fee-note">
            <span>最大支出项　<b>{{ data.reimbursements.largestCategory.name }} {{ money(data.reimbursements.largestCategory.amount) }}</b></span>
          </div>
        </div>
      </section>
      <section class="sec">
        <div class="sec-h">
          <h2>当前待审核</h2><span class="more">截至 {{ timestamp(data.reviews.asOf) }}</span>
        </div>
        <div class="kpis">
          <div v-for="row in data.pending" :key="row.label" class="kpi">
            <div class="lb">{{ row.label }}待审</div>
            <div class="val">{{ numberText(row.pendingCount) }}<small>笔</small></div>
            <div class="cmp">超 {{ row.overdueThresholdHours }} 小时 {{ row.overdueCount }} 笔</div>
            <div v-if="row.oldestPendingHours != null" class="cmp">最长等待 {{ row.oldestPendingHours }} 小时</div>
          </div>
        </div>
      </section>
      <section class="sec">
        <div class="sec-h">
          <h2>运单量趋势</h2>
          <span class="more">合计 {{ compact(data.waybillTrend.totalWaybillCount) }} 单</span>
        </div>
        <div class="trend">
          <div class="trend-h">
            <span class="t">{{ periods[type].trend }}</span
            ><span class="tag"
              >{{ data.waybillTrend.averageUnit === 'SEGMENT' ? '段' : '日' }}均 {{ numberText(data.waybillTrend.averageWaybillCount) }} 单 · 净重
              {{ compact(data.waybillTrend.totalNetTons) }} 吨</span
            >
          </div>
          <div class="legend"><span>运单数</span><span>净重吨数</span></div>
          <svg viewBox="0 0 360 104" preserveAspectRatio="none" role="img" aria-label="运单数和净重吨数">
            <defs>
              <linearGradient id="bars" x1="0" x2="0" y1="0" y2="1">
                <stop stop-color="#5B9BFF" />
                <stop offset="1" stop-color="#3D7EE8" />
              </linearGradient>
            </defs>
            <line x1="0" y1="96" x2="360" y2="96" stroke="#edf1fa" />
            <rect
              v-for="item in chart"
              :key="item.label"
              :x="item.x - item.width / 2"
              :y="item.y"
              :width="item.width"
              :height="96 - item.y"
              rx="4"
              fill="url(#bars)"
            />
            <polyline
              :points="chart.map((p) => p.x + ',' + p.y).join(' ')"
              fill="none"
              stroke="#2e7cf6"
              stroke-width="1.5"
              opacity=".5"
            />
            <polyline
              :points="chart.map((p) => p.x + ',' + p.weightY).join(' ')"
              fill="none"
              stroke="#ff9f43"
              stroke-width="1.8"
            />
            <g v-for="item in chart" :key="item.label" text-anchor="middle">
              <circle :cx="item.x" :cy="item.y" r="2.2" fill="#2e7cf6" stroke="white" />
              <circle :cx="item.x" :cy="item.weightY" r="2.6" fill="#ff9f43" stroke="white" />
              <text :x="item.x" :y="52 + item.y / 2" font-size="11" font-weight="800" fill="white">
                {{ item.orders }}
              </text>
              <text :x="item.x" :y="item.weightY - 7" font-size="9" font-weight="600" fill="#e58a2b">
                {{ item.weightLabel }}
              </text>
            </g>
          </svg>
          <div class="trend-x">
            <span v-for="p in chart" :key="p.label">{{ p.label }}</span>
          </div>
        </div>
      </section>
      <section class="sec">
        <div class="sec-h">
          <h2>经营分析</h2>
          <span v-if="data.insights.length" class="more">{{ data.insights.length }} 项 · 点击展开</span>
        </div>
        <div v-if="data.insights.length" class="alerts">
          <article
            v-for="a in data.insights"
            :key="a.title"
            class="alert"
            :class="[a.level === 'HIGH' ? 'lv-h' : 'lv-m', { open: expanded.has(a.title) }]"
          >
            <button class="alert-top" :aria-expanded="expanded.has(a.title)" @click="toggle(a.title)">
              <span class="alert-ico">{{ a.code === 'HIGH_FUEL_STREAK' ? '⛽' : a.code === 'GROSS_MARGIN_DECLINE' ? '📉' : '📋' }}</span>
              <span class="alert-tt"
                ><span class="t1">{{ a.title }}</span
                ><span class="t2">{{ a.summary }}</span></span
              >
              <span
                ><span class="alert-lv">{{ a.level === 'HIGH' ? '高' : '中' }}</span
                ><span class="chev">▾</span></span
              >
            </button>
            <div class="alert-detail">
              <div v-for="{ label, value } in a.metrics" :key="label" class="row">
                <span>{{ label }}</span
                ><b>{{ value }}</b>
              </div>
            </div>
          </article>
        </div>
        <p v-else class="kpi empty">本期暂无经营预警</p>
      </section>
      <div v-if="data.operatingTip" class="sec">
        <div class="tip">💡 <div><b>经营提示</b>　{{ data.operatingTip }}</div></div>
      </div>
      <p class="notice">更新于 {{ timestamp(data.generatedAt) }}</p>
    </template>
  </div>
</template>
