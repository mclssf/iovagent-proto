import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { workspaceUser } from '@/views/AgentWork/projectWorkspace';
import { caseId, sampleOrder } from '@/views/AgentWork/insight/sample';
import { balance, dateOf, makeManifest, midnight, minute, countReceipts, receiptStatus, type Receipt, type Trip } from '@/views/AgentWork/waste/records';
import type { MonitoringHour } from '@/views/Phase1/hourlyResults';
import type { Order } from '@/views/AgentWork/interface';
import { defaultRules, initialPlaces, investigate, notify, presentOrder, type Place, type Review, type Conclusion } from '@/views/AgentWork/waste/risk';
import { monitoringSkillEnabled, usePhase1 } from './phase1';
import type { P1Config } from '@/views/AgentWork/interface';

interface Snapshot {
  started: number; places: Place[]; reviews: Record<string, Review>;
  corrected: Record<string, number>; config: P1Config;
}

export const useWaste = defineStore('power-waste', () => {
  const monitoring = usePhase1();
  const project = ref('');
  const now = ref(0);
  const trips = ref<Trip[]>([]);
  const receipts = ref<Receipt[]>([]);
  const places = ref<Place[]>([]);
  const reviews = ref<Record<string, Review>>({});
  const corrected = ref<Record<string, number>>({});
  const view = ref({ site: '', order: '', material: '', carrier: '', route: '', state: '', from: '', to: '', scroll: 0, listScroll: 0 });
  let started = 0;
  let storage = '';
  const config = computed(() => monitoring.config(project.value));
  const rules = computed(() => config.value.waste || defaultRules);
  const byId = computed(() => new Map(trips.value.map(t => [t.id, t])));
  const uploads = computed(() => {
    const map = new Map<string, Receipt[]>();
    for (const r of receipts.value) {
      if (!map.has(r.order)) map.set(r.order, []);
      map.get(r.order)!.push(r);
    }
    return map;
  });
  const findings = computed(() => {
    // Match first occurrences in chronological order without modifying stored zones in a getter.
    const pool = places.value.slice();
    const found = investigate(trips.value, pool, reviews.value, config.value, now.value);
    return new Map(found.map(f => [f.trip.id, f]));
  });
  const orders = computed(() => [
    sampleOrder(now.value),
    ...trips.value.map(t => presentOrder(t, reviews.value[t.id], findings.value.get(t.id))),
  ]);
  function parkingHours(orderId: string): MonitoringHour[] {
    const hour = 60 * minute;
    const results = new Map<number, MonitoringHour>();
    for (const f of findings.value.values()) {
      const { trip, reason, status } = f;
      if (orderId && orderId !== trip.id) continue;
      const event = trip.stop!;
      const start = Math.floor(event.receivedAt / hour) * hour;
      const end = start + hour;
      if (end > now.value) continue;
      if (!results.has(start)) results.set(start, { start, end, monitoredOrders: trips.value.filter(t =>
        (!orderId || orderId === t.id) && t.depart < end && (t.acceptance === '在途' || t.depart + 150 * minute > start)
      ).length, eventCount: 0, highRisk: 0, lowRisk: 0, statusUpdates: 0, details: [] });
      const row = results.get(start)!;
      row.eventCount++;
      if (status === '优先核查') row.highRisk++;
      if (status === '资料待核' || status === '待核查') row.lowRisk++;
      row.details.push({ id: event.id, orderId: trip.id, text: [event.address, status, reason].join(' · ') });
    }
    return [...results.values()].reverse();
  }
  function columns(t: Trip) {
    return { 物料: t.material, 出厂净重: t.weight.toFixed(2)+' 吨', 约定接收单位: t.receiver.name, 验收状态: t.acceptance, 磅差: balance(t).label, 环保回执: receiptSummary(t.id) };
  }
  function orderSheet(rows: Order[]) {
    return rows.map(o => {
      const trip = byId.value.get(o.id);
      return { 运单号: o.id, 车牌号: o.plate, 司机: o.driver, 线路: o.route, 承运商: o.carrier, 状态: o.status, 风险: o.risk,
        ...(trip ? columns(trip) : o.id === caseId ? { 物料: '粉煤灰', 约定接收单位: '资源化接收点B', 验收状态: '已签收' } : {}), 异常说明: o.issue, 开始时间: o.startTime };
    });
  }
  function save() {
    if (!storage) return;
    const data: Snapshot = { started, reviews: reviews.value, places: places.value, corrected: corrected.value, config: config.value };
    try { localStorage.setItem(storage, JSON.stringify(data)); } catch { /* Keep the in-memory review. */ }
  }
  watch([reviews, places, config, corrected], save, { deep: true });

  function tick(time = Date.now()) {
    if (!project.value) return;
    const anchor = Math.max(started, midnight(started) + 594 * minute);
    now.value = anchor + Math.floor((time - started) / minute) * minute;
    if (!monitoringSkillEnabled(config.value, 'p1-parking')) return;
    for (const { trip, site, status, reason } of findings.value.values()) {
      if (site && !places.value.some(p => p.name === site)) {
        places.value.push({ ...trip.stop!.position!, name: site, radius: 0 });
      }
      if (!trip.ongoing || trip.acceptance !== '在途' || status !== '优先核查' || reviews.value[trip.id]) continue;
      const at = trip.stop!.occurredAt + config.value.parking.thresholdMinutes * minute;
      const record: Review = { order: trip.id, site: site!, reason, event: trip.stop!.id, at,
        deadline: at + rules.value.timeout * minute, notices: [], history: [] };
      notify(record, config.value, at, '当班运营');
      reviews.value[trip.id] = record;
    }
    for (const r of Object.values(reviews.value)) {
      if (!r.taken && !r.closed && now.value >= r.deadline) notify(r, config.value, r.deadline, '值班主管');
    }
  }

  function open(id: string) {
    const key = 'iovagent:solid-waste:v1:' + workspaceUser() + ':' + id;
    if (storage === key) return;
    let saved: Snapshot | undefined;
    try { saved = JSON.parse(localStorage.getItem(key) || 'null'); } catch { /* Start with the initial manifest. */ }
    storage = key;
    project.value = id;
    const time = Date.now();
    const current = saved && dateOf(saved.started) === dateOf(time) ? saved : undefined;
    started = current?.started ?? time;
    monitoring.configs[id] = saved?.config || monitoring.config(id);
    reviews.value = current?.reviews || {};
    places.value = saved?.places || initialPlaces();
    corrected.value = current?.corrected || {};
    const data = makeManifest(id, Math.max(started, midnight(started) + 594 * minute));
    trips.value = data.trips;
    receipts.value = data.receipts;
    for (const r of receipts.value) if (corrected.value[r.id]) r.attempts.push({ at: corrected.value[r.id], status: '成功', reason: '' });
    Object.assign(view.value, { site: '', order: '', material: '', carrier: '', route: '', state: '', from: '', to: '', scroll: 0, listScroll: 0 });
    tick(time);
    save();
  }

  function receiptSummary(id: string) {
    const rows = uploads.value.get(id) || [];
    const counts = countReceipts(rows);
    return rows.length ? counts.成功 + '/' + rows.length + ' 成功' : '—';
  }
  function confirmReceipt(r: Receipt) {
    if (receiptStatus(r) !== '失败') return;
    corrected.value[r.id] = now.value;
    r.attempts.push({ at: now.value, status: '成功', reason: '' });
  }
  function take(r: Review) {
    if (r.taken) return;
    r.taken = now.value;
    r.history.push({ time: now.value, operator: workspaceUser(), text: '接手核查' });
  }
  function conclude(r: Review, conclusion: Conclusion, evidence: string, zone?: { purpose: string; until: string } | 'focus') {
    if (!r.taken || r.closed || !evidence.trim()) return;
    const place = places.value.find(p => p.name === r.site)!;
    const trip = byId.value.get(r.order)!;
    let note = '';
    if (zone === 'focus') {
      place.focus = true;
      note = ' · 设为重点关注';
    } else if (zone) {
      place.radius ||= rules.value.radius;
      place.permit = { material: trip.material, since: now.value, ...zone };
      note = ' · 登记正常区：' + trip.material + '，' + zone.purpose + '，有效至 ' + zone.until;
    }
    r.conclusion = conclusion;
    if (conclusion !== '证据不足继续跟进') r.closed = now.value;
    r.history.push({ time: now.value, operator: workspaceUser(), text: conclusion + '：' + evidence.trim() + note });
  }
  function retry(r: Review, index: number) {
    const n = r.notices[index];
    if (n.status === '已送达' || r.notices.slice(index + 1).some(m => m.level === n.level)) return;
    notify(r, config.value, now.value, n.level, true);
  }
  return { project, now, places, trips, receipts, reviews, config, rules, view, orders, byId, findings, uploads,
    open, tick, take, retry, conclude, receiptSummary, confirmReceipt, parkingHours, columns, orderSheet };
});
