import type { useWaste } from '@/pinia/solidWaste';
import type { ChatMessage } from '../interface';
import { balance, countReceipts, receiptStatus, chinaTime, dateOf, day, periods, materials, type Trip, type Receipt } from './records';
import { phase, duration } from './risk';
import { wasteSkills } from './workflows';

type Industry = ReturnType<typeof useWaste>;
type Kind = 'risk' | 'balance' | 'upload' | 'week';
type Row = Record<string, string | number>;
export interface WasteReport { name: string; skillId: string; skillName: string; sheets: Record<string, Row[]> }
export interface WasteQuery {
  kind: Kind; period: '今天' | '昨天' | '上周' | '近期'; material?: string; site?: string;
  carrier?: string; receiver?: string; subset?: '缺单' | '失败' | '未接手' | '未成功' | '未签收';
}
const sum = (list: Trip[]) => +list.reduce((n,t) => n + t.weight, 0).toFixed(2);
const unique = (items: string[]) => [...new Set(items)];
const groupBy = <T>(rows: T[], key: (t: T) => string) => unique(rows.map(key)).map(k => ({ key: k, rows: rows.filter(t => key(t) === k) }));
const basic = (t: Trip) => ({
  运单号: t.id, 车牌号: t.plate, 出厂时间: chinaTime(t.depart), 物料: t.material, 接收单位: t.receiver.name,
  承运商: t.carrier, 出厂净重吨: t.weight, 实收吨: t.received ?? '—', 验收状态: t.acceptance, 磅差: balance(t).label,
});
function groupTrips(trips: Trip[], key: (t: Trip) => string) {
  return groupBy(trips,key).map(({ key, rows }) => ({
    分组: key, 车次: rows.length, 出厂净重吨: sum(rows), 已签收: rows.filter(t => t.acceptance === '已签收').length,
    超差: rows.filter(t => balance(t).over).length,
  }));
}
function receiptRow(r: Receipt) {
  const latest = r.attempts[r.attempts.length-1];
  return {
    运单号: r.order, 平台: r.platform, 数据项: r.item, 应传时间: chinaTime(r.due), 状态: receiptStatus(r), 尝试次数: r.attempts.length,
    最后回执: latest && latest.status !== '待回执' ? 'HZ-' + r.id + '-' + r.attempts.length : '—',
    回执时间: latest && latest.status !== '待回执' ? chinaTime(latest.at) : '—', 原因: latest?.reason || '—', 经办人: r.owner,
    建议: !latest ? '补传' : latest.status === '待回执' ? '先查回执' : latest.status === '失败' ? '补齐资料后重试' : '—',
  };
}

function interpret(raw: string, w: Industry, previous?: WasteQuery): WasteQuery | undefined {
  const guide = wasteSkills.find(s => s.prompt === raw);
  const site = w.places.find(p => raw.includes(p.name))?.name;
  const explicit: Kind | undefined = guide ? guide.id.slice(6) as Kind
    : /周报|周汇总|上周.*(运了|外运|发了|发运|灰渣|吨)/.test(raw) ? 'week'
    : /环保|漏传|补传|上传情况|待回执/.test(raw) ? 'upload'
    : /磅单|短收|多收|磅差|过磅|缺磅|收发重量|对账表/.test(raw) ? 'balance'
    : site || /倾倒|偷倒|长停|灰罐车.*停|停车|停靠|窝点|在途预警/.test(raw) ? 'risk' : undefined;
  const follow = !guide && previous && (!explicit || previous.kind === explicit) && /只看|按承运商|按接收单位|改成|改为|再查|拆分|展开|明细|分组|筛选|导出|缺单|接手|失败|那|呢|全部|第二条|粉煤灰|炉渣|石膏|^(上周|昨天|今天)[，。 ]*$/.test(raw);
  if (!explicit && !follow) return;
  const kind = explicit || previous!.kind;
  const last = follow ? previous : undefined;
  const period = /上周|上星期/.test(raw) ? '上周' : /昨天|昨日/.test(raw) ? '昨天' : /今天|今日/.test(raw) ? '今天'
    : /最近|近\s*\d+\s*天/.test(raw) ? '近期' : last?.period ?? (kind === 'week' ? '上周' : kind === 'balance' ? '昨天' : '今天');
  const all = /全部|不限/.test(raw);
  const material = materials.filter(m => raw.includes(m));
  return { kind, period, site: site || last?.site,
    material: all ? undefined : material.length === 1 ? material[0] : last?.material,
    carrier: all ? undefined : w.trips.find(t=>raw.includes(t.carrier))?.carrier || last?.carrier,
    receiver: all ? undefined : w.trips.find(t=>raw.includes(t.receiver.name))?.receiver.name || last?.receiver,
    subset: guide || all ? undefined : /缺单明细|只看缺/.test(raw) ? '缺单' : /没.*接手|未接手/.test(raw) ? '未接手'
      : /失败的|只看失败/.test(raw) ? '失败' : /第二条|未签收明细/.test(raw) ? '未签收' : /只看未成功/.test(raw) ? '未成功' : last?.subset };
}

function riskResult(w: Industry, trips: Trip[], q: WasteQuery) {
  const rows = trips.filter(t => w.findings.has(t.id) && (!q.site || w.findings.get(t.id)?.site === q.site)
    && (q.subset !== '未接手' || (w.reviews[t.id] && !w.reviews[t.id].taken)));
  const priority = rows.filter(t => w.reviews[t.id] && !w.reviews[t.id].closed);
  const lines = [`共 ${rows.length} 趟停车记录，${priority.length} 趟优先核查。停车不代表已经卸货。`];
  for (const t of priority) {
    const r = w.reviews[t.id];
    const history = [...w.findings.values()].filter(f=>f.site === r.site && f.status !== '合理停靠' && f.trip.stop!.occurredAt >= w.now - w.rules.days * day);
    const delivery = new Map(r.notices.map(n => [n.level, n.status]));
    lines.push(`${t.id} · ${t.plate} · ${r.site} · 停留 ${duration(t,w.now)} 分钟。${r.reason}，近 ${w.rules.days} 天 ${unique(history.map(f=>f.trip.plate)).length} 车 ${history.length} 趟。${phase(r)}，${[...delivery].map(([level,status])=>level+'短信'+status).join('、')}。请先向调度核对改派，再向${t.receiver.name}确认预约。`);
  }
  for (const t of rows.filter(t=>!priority.includes(t)).slice(0,10)) {
    const f = w.findings.get(t.id)!;
    lines.push(`${t.id} · ${t.plate} · ${w.reviews[t.id]?.conclusion || f.status}：${f.reason}`);
  }
  if (q.site) for (const { key, rows: group } of groupBy(rows,t=>t.carrier)) lines.push(`${key}：${group.length} 趟，未办结预警 ${group.filter(t=>priority.includes(t)).length} 条。`);
  const first = priority[0] || rows[0];
  return { lines, actions: first && { site: w.findings.get(first.id)?.site, order: first.id } };
}

export function wasteAnswer(raw: string, w: Industry, previous?: WasteQuery): { message: ChatMessage; report?: WasteReport } | undefined {
  const q = interpret(raw.trim(), w, previous);
  if (!q) return;
  const skill = wasteSkills.find(s=>s.id==='waste-'+q.kind)!;
  const { today, yesterday, monday, lastWeek } = periods(w.now);
  const [begin,end] = q.period === '上周' ? [lastWeek,monday] : q.period === '昨天' ? [yesterday,today]
    : [q.period === '近期' ? w.now - w.rules.days*day : today, w.now+1];
  const title = [q.period === '近期' ? '近 '+w.rules.days+' 天' : q.period,q.material,q.carrier,q.receiver,q.subset].filter(Boolean).join(' · ');
  const msg: ChatMessage = {
    role: 'agent', title: skill.name, text: '', progressMode: true, wasteQuery: q,
    steps: [
      { title: '读取项目数据', text: title+'：'+skill.sources },
      { title: '关联车次', text: '按运单号和车次核对物料、接收单位与业务凭证。' },
      { title: '核对业务记录', text: skill.steps, skill: skill.name },
      { title: '整理结果', text: skill.output },
    ],
  };
  if (['上周','昨天','今天'].filter(k=>raw.includes(k)).length > 1 || /只看/.test(raw) && materials.filter(m=>raw.includes(m)).length>1) {
    msg.result = '请确认要查询的时间和物料范围，例如“昨天，只看粉煤灰”。';
    return { message: msg };
  }
  const inRange = (n: number) => n >= begin && n < end;
  const filtered = w.trips.filter(t => (!q.material || t.material===q.material) && (!q.carrier || t.carrier===q.carrier) && (!q.receiver || t.receiver.name===q.receiver));
  const trips = filtered.filter(t => inRange(q.kind === 'risk' ? t.stop?.occurredAt ?? 0 : t.depart));
  const items = w.receipts.filter(r => inRange(r.due) && filtered.includes(w.byId.get(r.order)!));
  const sheets: Record<string,Row[]> = {};
  const lines: string[] = [title + '  |  ' + dateOf(begin) + ' 至 ' + chinaTime(end-1) + '（北京时间）'];
  const group = /按承运商|按接收单位/.test(raw) && !wasteSkills.some(s=>s.prompt === raw);
  let focus: Trip[] = trips;
  if (q.kind === 'risk') {
    const res = riskResult(w, trips, q);
    lines.push(...res.lines);
    msg.wasteActions = res.actions;
    focus = trips.filter(t => t.stop && (!q.site || w.findings.get(t.id)?.site === q.site));
  } else if (q.kind === 'balance') {
    const signed = trips.filter(t => t.acceptance === '已签收');
    const comparable = signed.filter(t=>balance(t).gap != null);
    const missing = signed.filter(t => !t.conflict && t.received == null);
    const multiple = signed.filter(t => t.conflict);
    const over = comparable.filter(t => balance(t).over).sort((a,b) => balance(b).gap! - balance(a).gap!);
    focus = q.subset === '缺单' ? missing : signed;
    lines.push(`出厂 ${trips.length} 趟，已签收 ${signed.length} 趟，可比 ${comparable.length} 趟。合同容差外 ${over.length} 趟，缺单 ${missing.length} 趟，多磅待确认 ${multiple.length} 趟。`);
    for (const t of q.subset === '缺单' ? missing : [...over,...missing,...multiple]) {
      const b = balance(t);
      lines.push(`${t.id} · ${t.receiver.name} · ${b.label}` + (b.percent == null ? '，请计量员补核' : `，出厂 ${t.weight.toFixed(2)} 吨，实收 ${t.received!.toFixed(2)} 吨，差率 ${Math.abs(b.percent).toFixed(2)}%（容差 ${t.tolerance.toFixed(2)}%）`));
    }
    if (focus.length) {
      sheets.接收单位汇总 = groupTrips(focus,t=>t.receiver.name);
      sheets.磅单明细 = focus.map(t=>({ ...basic(t), 差重吨: balance(t).gap ?? '—', 差率百分比: balance(t).percent?.toFixed(2) ?? '—', 容差百分比:t.tolerance }));
      sheets.待核清单 = sheets.磅单明细.filter(r=>r.差率百分比==='—');
      msg.wasteActions = { order: (q.subset === '缺单' ? missing[0] : over[0] || focus[0]).id };
    }
  } else if (q.kind === 'upload') {
    const c = countReceipts(items);
    const todo = items.filter(r=>receiptStatus(r)!=='成功' && (q.subset!=='失败' || receiptStatus(r)==='失败')).sort((a,b)=>a.due-b.due);
    lines.push(`应传 ${items.length} 项，成功 ${c.成功}，未传 ${c.未传}，待回执 ${c.待回执}，失败 ${c.失败}。成功率：${c.rate}。`);
    sheets.平台汇总 = groupBy(items,r=>r.platform+' · '+r.item).map(({key,rows})=>{
      const g = countReceipts(rows);
      lines.push(`${key}：应传 ${rows.length}，成功 ${g.成功}，未传 ${g.未传}，待回执 ${g.待回执}，失败 ${g.失败}（${g.rate}）`);
      return { 平台及数据项:key,应传:rows.length,成功:g.成功,未传:g.未传,待回执:g.待回执,失败:g.失败,成功率:g.rate };
    });
    sheets.补传清单 = todo.map(receiptRow);
    for (const r of sheets.补传清单.slice(0,10)) lines.push(`${r.运单号} · ${r.数据项} · ${r.状态}${r.原因 === '—' ? '' : '（'+r.原因+'）'} · ${r.经办人}：${r.建议}`);
    if (q.subset==='失败') for (const g of groupBy(todo,r=>r.attempts[r.attempts.length-1]!.reason)) lines.push(g.key+'：'+g.rows.length+' 项');
    const first = todo.find(r=>receiptStatus(r)==='失败') || todo[0];
    if (first) msg.wasteActions = { order: first.order };
    focus = unique(items.map(r=>r.order)).map(id=>w.byId.get(id)!);
  } else {
    const signed = trips.filter(t=>t.acceptance==='已签收').length;
    const refused = trips.filter(t=>t.acceptance==='拒收退运').length;
    const open = trips.filter(t=>t.acceptance!=='已签收');
    const gaps = trips.filter(t=>balance(t).over);
    const pending = trips.filter(t=>w.reviews[t.id] && !w.reviews[t.id].closed);
    const missed = items.filter(r=>receiptStatus(r)!=='成功');
    lines.push(`1. 有效出厂 ${trips.length} 趟，净重 ${sum(trips).toFixed(2)} 吨。`,
      `2. 已签收 ${signed} 趟，拒收退运 ${refused} 趟，其余待核 ${open.length-refused} 趟。`,
      `3. 磅差超限 ${gaps.length} 趟，未办结风险点 ${unique(pending.map(t=>w.reviews[t.id].site)).length} 个，按应传截止时间统计环保未成功 ${missed.length} 项。请结算、运营、环保分别跟进。`);
    if (q.subset === '未签收') {
      focus = open;
      for (const t of open) lines.push(t.id+' · '+t.carrier+' · '+t.acceptance);
    }
    sheets.周汇总 = groupTrips(focus,t=>t.material);
    for (const r of sheets.周汇总) lines.push(`${r.分组}：${r.车次} 趟 / ${Number(r.出厂净重吨).toFixed(2)} 吨`);
    sheets.分物料去向 = groupTrips(focus,t=>t.material+' · '+t.receiver.name);
    sheets.承运商 = groupTrips(focus,t=>t.carrier);
    sheets.逐车明细 = focus.map(basic);
    sheets.未办事项 = [
      ...open.map(t=>({运单号:t.id,事项:t.acceptance,责任人:'调度'})),
      ...gaps.map(t=>({运单号:t.id,事项:balance(t).label,责任人:'结算'})),
      ...pending.map(t=>({运单号:t.id,事项:w.reviews[t.id].site,责任人:'值班运营'})),
      ...missed.map(r=>({运单号:r.order,事项:r.item+' · '+receiptStatus(r),责任人:r.owner})),
    ];
  }
  if (group) {
    const split = groupTrips(focus,t=>raw.includes('按承运商') ? t.carrier : t.receiver.name);
    for (const r of split) lines.push(`${r.分组}：${r.车次} 趟 / ${r.出厂净重吨} 吨`);
  }
  if (!focus.length) lines.push('未找到匹配的记录，请调整时间或筛选条件。');
  const exportFile = focus.length && Object.keys(sheets).length && /导出|生成|对账表|汇总表|补传清单|周报|下载|excel/i.test(raw);
  msg.result = lines.join('\n');
  return { message: msg, report: exportFile ? { name: skill.output, skillId: skill.id, skillName: skill.name, sheets } : undefined };
}
