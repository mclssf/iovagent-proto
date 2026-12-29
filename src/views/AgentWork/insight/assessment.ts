import type { Analysis, Boundary, Finding, Observation, OrderContext, Point, Rules } from './model';
import { chinaTime, minute } from '../waste/records';

export const duration = (e: Observation) => Math.floor((e.to - e.from) / minute);
export const longEnough = (e: Observation, r: Rules) => r.strict ? e.to-e.from > r.minutes*minute : duration(e) >= r.minutes;
export const timeRule = (r: Rules) => (r.strict ? '超过 ' : '至少 ') + r.minutes + ' 分钟';
export const clock = (e: Observation) => chinaTime(e.from).slice(11) + '–' +
  (chinaTime(e.to).slice(0,10) === chinaTime(e.from).slice(0,10) ? chinaTime(e.to).slice(11) : chinaTime(e.to));
export const anchor = (e: Observation) => e.kind === '缺口' ? e.path[0] : e.path[Math.floor(e.path.length / 2)];

// Local tangent-plane approximation for small GCJ-02 polygons. Test every edge, not a POI centroid.
export function distance(a: Point, b: Point) {
  return 111320 * Math.hypot((a[0] - b[0]) * Math.cos(a[1] * Math.PI / 180), a[1] - b[1]);
}
export function boundaryDistance(point: Point, area: Boundary) {
  const cos = Math.cos(point[1] * Math.PI / 180);
  let meters = Infinity;
  let nearest: Point | undefined;
  let inside = false;
  const ring = area.polygon;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i+1) % ring.length];
    const x = (b[0] - a[0]) * cos, y = b[1] - a[1];
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < a[0] + (point[1] - a[1]) * (b[0] - a[0]) / y) inside = !inside;
    const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * cos * x + (point[1] - a[1]) * y) / (x*x + y*y || 1)));
    const candidate: Point = [a[0] + t * (b[0] - a[0]), a[1] + y * t];
    const d = distance(point, candidate);
    if (d < meters) { nearest = candidate; meters = d; }
  }
  return { area, nearest, meters: Math.round(meters), inside };
}

export function assess(context: OrderContext, rules: Rules, receipts = true): Finding[] {
  const areas = context.boundaries.filter(a => rules.area === '仅风险点' ? a.privatePoint
    : rules.area === '水岸及客户区域' || rules.area.includes(a.type));
  if (rules.area === '仅风险点' && !areas.length) return [];
  const results: Finding[] = [];
  for (const e of context.observations) {
    const leg = context.legs.find(l => l.id === e.leg && l.order === context.scope.order && l.plate === e.plate);
    if (!leg || e.from < leg.from || e.to > Math.min(context.cutoff, leg.to) || e.from > e.to) continue;
    const point = anchor(e);
    const gap = e.kind === '缺口';
    const stop = e.kind === '停车';
    const match = !gap && point ? areas.map(a => boundaryDistance(point, a))
      .sort((a,b) => Number(b.inside)-Number(a.inside) || a.meters-b.meters)[0] : undefined;
    const error = e.precision + (match?.area.precision || 0);
    const uncertain = match && !match.inside && Math.abs(match.meters - rules.meters) <= error;
    const close = match && (match.inside || match.meters + error <= rules.meters);
    const long = stop && longEnough(e, rules);
    const proof = receipts && stop && point && e.proof?.order === context.scope.order &&
      e.proof.from <= e.from && e.proof.to >= e.to && distance(e.proof.center,point) <= e.proof.radius ? e.proof : undefined;
    const finding: Finding = {
      id: e.leg + ':' + e.id, event: e, priority: '关注区域', summary: '', error,
      area: match?.area, nearest: match?.nearest, meters: match?.meters,
      environment: match ? (match.inside ? '位于' : '邻近') + match.area.name + '，距边界约 ' + match.meters + ' 米。' + match.area.source
        : gap ? '中断期间位置未知，不推算与边界的距离。' : '缺少位置或所选区域边界，无法计算距离。',
      business: proof?.text || (stop ? receipts ? '未匹配本单同地点、同时段的计划停靠凭证。' : '业务凭证核对中。' : '无可核实的停车事实。'),
      rule: rules.area + ' · 区内或距边界 ≤ ' + rules.meters + ' 米，停车' + timeRule(rules) + '。' +
        (rules.action ? '核实后建议' + rules.action + '。' : ''),
      limits: '可能存在临时调度或排队。影像仅说明环境，不证明当时行为。',
      advice: '核对派车指令、停靠用途和收方过磅凭证。',
    };
    if (gap || !point) {
      finding.priority = '数据不足';
      finding.summary = gap ? duration(e) + ' 分钟无有效定位，无法判断区间行为。' : '事件缺少有效位置，无法判断是否邻近敏感区。';
      finding.limits = '不能把缺失定位当成停车，不能推定途经地点。';
      finding.advice = '检查车机在线记录，补取原始定位。';
    } else if (proof) {
      finding.priority = '已有解释';
      finding.summary = '停靠与本单地点、时段和业务凭证相符。';
      finding.change = '已核对业务凭证，按正常停靠解释保留。';
      finding.limits = '仅解释本单本次停靠，不代表其他车次。';
      finding.advice = '留存匹配凭证，核对签收。';
    } else if (e.kind === '经过') {
      if (!close && !uncertain) continue;
      finding.summary = '车辆持续行驶，仅经过关注区域。';
      finding.limits = '经过敏感区域不构成异常停车。';
      finding.advice = '无需按停车处置。';
    } else if (e.kind === '偏离') {
      finding.priority = '需关注';
      finding.summary = '存在路线偏离，不能据此推断停靠。';
      finding.advice = '核对改派和绕行记录。';
    } else if (long && close) {
      finding.priority = '优先核查';
      finding.summary = '连续停车 ' + duration(e) + ' 分钟，距' + match.area.name + '边界约 ' + match.meters + ' 米。';
      if (rules.scene === '固废运输') finding.limits += '尚不能据此确认发生倾倒。';
    } else if (e.alert) {
      finding.priority = '需关注';
      finding.summary = '仍有独立预警待核查：' + e.alert;
      finding.limits = '未明确命中本次邻近规则，不代表已有预警解除。';
    } else if (long && (uncertain || !match)) {
      finding.priority = '需关注';
      finding.summary = uncertain ? '定位误差跨越邻近阈值，需复核边界。' : '长停未匹配到有效边界，需核对停靠计划。';
    } else {
      finding.summary = long ? '本次停车在所选关注范围外。' : '没有达到停车' + timeRule(rules) + '的条件。';
    }
    if (uncertain) finding.environment += ' 误差范围跨越本次距离阈值。';
    if (stop && context.observations.some(o => o.kind === '缺口' && o.plate === e.plate && o.leg === e.leg && o.from < e.to && o.to > e.from)) {
      finding.priority = '需关注';
      finding.summary = '停车记录与定位中断重叠，连续停留时长待核。';
      finding.limits = '停车事件来自监听记录，缺口期间缺少有效定位，不按连续停车认定。';
    }
    results.push(finding);
  }
  return results;
}

export const hit = (f: Finding) => f.priority === '优先核查' || f.priority === '需关注';
export function summary(run: Analysis) {
  const priority = run.findings.filter(f => f.priority === '优先核查').length;
  const attention = run.findings.filter(f => f.priority === '需关注').length;
  if (run.status === '数据不足') return '数据不足，无法完整核查本单。';
  if (run.status === '无命中') return '在本次已覆盖数据和规则内未发现匹配风险。';
  return priority + ' 处优先核查 · ' + attention + ' 处需关注';
}

export function explain(run: Analysis, text: string, findingId?: string) {
  const f = run.findings.find(item => item.id === findingId);
  if (/重新获取|调取|上传|查询其他|实时|新增证据/.test(text)) return '我只能核对这张运单已有的资料，还没有新的定位或现场凭证。';
  if (/摘要|总结|汇总|整单|全程/.test(text) || !f) {
    const attention = run.findings.filter(hit);
    const gaps = run.findings.filter(r => r.event.kind === '缺口');
    const stops = run.findings.filter(r => r.priority === '已有解释');
    const facts = [
      attention.length ? '建议先核对' + attention.map(r => r.event.address).join('、') + '。' : summary(run),
      ...attention.map(r => clock(r.event) + '，' + r.summary),
      ...gaps.map(r => r.summary),
      ...stops.map(r => r.event.address + '的停靠有匹配凭证。'),
      attention[0]?.advice || run.context.missing.join('；'),
    ];
    return run.scope.order + ' · V' + run.version + '\n' + facts.filter(Boolean).join('\n');
  }
  const e = f.event;
  const source = 'V' + run.version + ' · #' + e.number + ' ' + e.address + ' · ' + clock(e);
  let answer: string;
  if (/建议|下一步|怎么办|怎么(查|核)|需要.*什么/.test(text)) answer = '建议先' + f.advice;
  else if (e.kind === '缺口') {
    answer = '这 ' + duration(e) + ' 分钟里没有有效定位。不能把这段时间算成停车，也不能推断车去了哪里。\n建议先' + f.advice;
  }
  else if (/正常|合理|解释|凭证/.test(text)) {
    answer = f.priority === '已有解释' ? f.business + '。这份凭证只适用于这次停靠。'
      : e.kind !== '停车' ? f.summary + f.limits
      : '有可能是临时调度、排队或等待放行。' + f.business + '建议先向调度核实，再对照接收记录。';
  } else if (/距离|多远|怎么量|离岸/.test(text)) answer = f.environment + ' ' + f.limits;
  else if (/多久|多长时间|几点/.test(text)) answer = e.address + '这段记录持续了 ' + duration(e) + ' 分钟。' + f.summary;
  else if (f.priority === '优先核查') {
    answer = '单看停车 ' + duration(e) + ' 分钟还不能判定异常。这里符合停车' + timeRule(run.rules) +
      '的条件，地点也在 ' + run.rules.meters + ' 米范围内。' + f.business + '\n' + f.limits;
  } else answer = f.summary + ' ' + f.business + '\n' + f.advice;
  return answer + '\n' + source;
}
