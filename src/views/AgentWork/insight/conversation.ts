import type { Analysis, Filter, Finding, OrderContext, Rules } from './model';
import { clock, duration, hit, longEnough, timeRule } from './assessment';
import { chinaTime } from '../waste/records';

const digits = '零一二三四五六七八九';
const explanation = /为什么|为何|依据|标准|意味着|怎么判断|怎么得出|什么意思|是什么|怎么定的/;

export function asksAboutRules(text: string) {
  return explanation.test(text) || /规则|条件|范围|敏感点/.test(text) && /多少|哪些|什么|多远|多久/.test(text);
}

export function acceptsRules(text: string) {
  return /^(?:好的?|好啊|可以|行|是的?|确定|确认|同意|开始|查吧|没问题|对的?|继续|确认开始|开始分析|开始核查|确认执行|确认并保存|保存规则|保存并核查|(?:就)?(?:按|照)(?:这个|此|上面|刚才的|原)(?:规则|范围|条件|方案)?(?:来|开始|执行|查|查吧|查一下|分析|核查)?)[。！!\s]*$/.test(text);
}

export function definesRule(text: string) {
  if (/^(?:按这个规则查|保存规则)$/.test(text) || asksAboutRules(text)) return false;
  return /(?:新增|设置|添加|定义|记录|记住|保存|我的|一条|判断|处理|本线路|自定义|调整|修改|制定|以后).{0,8}规则|规则[：:是]|以后|一旦|只要|超过.{0,10}(?:分钟|小时)|(?:如果|停车|停留|停靠|分钟|小时).{0,22}(?:就|则|判为|列为|提醒|预警|通知|核查)|(?:命中|发现|触发)(?:时|后)/.test(text);
}
function numberOf(raw: string) {
  if (/^-?\d/.test(raw)) return Number(raw);
  const normalized = raw.replace('两', '二');
  if (!normalized.includes('十')) return Number([...normalized].map(c => digits.indexOf(c)).join(''));
  const [a,b] = normalized.split('十');
  return (a ? digits.indexOf(a) : 1) * 10 + (b ? digits.indexOf(b) : 0);
}

export function ruleChange(input: string, current: Rules) {
  const text = input.replace(/半个?小时/g, '30分钟').replace(/([一二两三四五六七八九])百(?=米)/g, (_,n) => String(numberOf(n)*100));
  const next = { ...current };
  let changed = false;
  for (const [, value, unit] of text.matchAll(/(-?\d+(?:\.\d+)?|[零一二两三四五六七八九十]+)\s*(公里|千米|米|分钟|小时|分(?!析))/g)) {
    const amount = numberOf(value);
    if (unit === '米' || unit === '公里' || unit === '千米') next.meters = amount * (unit === '米' ? 1 : 1000);
    else {
      next.minutes = amount * (unit === '小时' ? 60 : 1);
      if (/(超过|大于|超出|多于|>)\s*[零一二两三四五六七八九十\d.]+\s*(分钟|小时|分)/.test(text)) next.strict = true;
      else delete next.strict;
    }
    changed = true;
  }
  if (/通用运输|普通运输|按通用|不是固废/.test(text)) next.scene = '通用运输';
  else if (/固废|倾倒/.test(text)) next.scene = '固废运输';
  if (/都查|都看|两种区域|全部区域|恢复全部|水岸及客户区域/.test(text)) next.area = '水岸及客户区域';
  else if (/(只|仅|限定).{0,5}(水岸|沿岸|河边|岸线|临水|水域)/.test(text)) next.area = '仅水岸';
  else if (/(只|仅|限定).{0,5}(客户|企业|围栏)/.test(text)) next.area = '仅客户区域';
  else if (/风险点|高危点|危险点|敏感点/.test(text)) next.area = '仅风险点';
  else if (definesRule(text) && /水岸|河边|岸线|沿岸|临水/.test(text)) next.area = '仅水岸';
  const action = text.match(/(?:就|则|需要|请|建议|命中后|改为|改成|以上|分钟|小时|[，,；]|^)\s*((?:优先|立即|马上|自动|先|直接|用短信|发短信|通过短信)?(?:通知|提示|提醒|预警|发短信|短信通知|上报|发给|联系|核查|复核|标记|标为|判为|列为|视为|按高风险|算作|算高风险).*)/);
  if (action) next.action = action[1].replace(/[。！]$/, '');
  else if (/(就|则|为|算|是|按|作|定)(高风险|高危)/.test(text)) next.action = '按高风险优先核查';
  if (/取消(?:短信|通知|处理建议|提醒)/.test(text)) delete next.action;
  if (/夜间|晚上|凌晨|次以上|偏航|车机|多次|重复|非工作|车速|天气|绕行|掉线|绕路|超速|白天/.test(text) ||
    (definesRule(text) && !action && !changed && next.area === current.area)) next.manual = input;
  if (/取消人工复核条件/.test(text)) delete next.manual;
  const valid = Number.isInteger(next.meters) && next.meters >= 1 && next.meters <= 5000 &&
    Number.isInteger(next.minutes) && next.minutes >= 1 && next.minutes <= 1440;
  return { next, valid, changed: changed || next.scene !== current.scene || next.area !== current.area ||
    next.action !== current.action || next.manual !== current.manual };
}

export function wantsNewAnalysis(text: string) {
  if (asksAboutRules(text) || /停了|距离有|多久|多少/.test(text)) return false;
  return /重新(分析|查|核查)|再查一次|调整|改为|改成|换成|改到|调到|设为|按.{0,12}(米|分钟|小时|通用|固废)|(?:只|仅).{0,5}(水岸|岸线|客户区域|临水|河边|水域|围栏)|^(?:停车|距离)?\s*(?:\d+\s*(?:米|分钟)|半个?小时)(?:再查)?$/.test(text);
}

export function filterOf(text: string): Filter | undefined {
  if (/取消筛选|清除筛选|显示全部|查看全部|恢复全部|全部线索/.test(text)) return '全部';
  if (!/只看|仅看|筛选|只显示|只要/.test(text)) return;
  if (/长停|长时间停|超时停/.test(text)) return '长时间停车';
  if (/优先|高风险/.test(text)) return '优先核查';
  if (/缺口|中断|数据不足/.test(text)) return '数据不足';
  if (/经过|关注区域/.test(text)) return '关注区域';
  if (/需关注/.test(text)) return '需关注';
  if (/已.*解释|正常/.test(text)) return '已有解释';
}

export function referenceOf(text: string, list: Finding[]) {
  const num = text.match(/(?:第|#|编号)\s*([一二两三四五六七八九十\d]+)/);
  if (num) return list.find(f => f.event.number === numberOf(num[1]));
  const named = list.find(f => text.includes(f.event.address));
  if (named) return named;
  const kind = /缺口|断点|中断|失联/.test(text) ? '缺口' : /正常经过|路过/.test(text) ? '经过' : undefined;
  return list.find(f => f.event.kind === kind);
}

export function ruleText(r: Rules) {
  const subject = r.area === '仅水岸' ? '水岸' : r.area === '仅客户区域' ? '客户敏感区域' :
    r.area === '仅风险点' ? '本线路已确认的风险点边界' : '水岸或客户敏感区域';
  return '我会重点查' + subject + '附近 ' + r.meters + ' 米内、连续停车' + timeRule(r) + '的地方，再核对停靠计划和凭证。' +
    (r.manual ? '\n需人工复核的条件：“' + r.manual + '”。这部分不自动判定。' : '') +
    (r.action ? '\n符合条件时，建议' + r.action + '，由运营人员确认执行。' : '');
}

export function confirmText(ctx: OrderContext, rules: Rules, revised: boolean) {
  const end = chinaTime(ctx.cutoff);
  const start = chinaTime(ctx.start);
  const scope = ctx.start ? start + ' 至 ' + (start.slice(0,10) === end.slice(0,10) ? end.slice(11) : end) : '截至 ' + end;
  if (revised) return '好，按' + rules.scene + '来查。' + ruleText(rules) + '\n现在开始吗？';
  const proof = ctx.plans.length ? '可以对照' + ctx.plans.join('；') + '。' : '目前没有可核对的停靠计划。';
  const lacks = ctx.missing.length ? '\n' + ctx.missing.join('；') + '。' : '';
  return '我只核对 ' + ctx.scope.order + ' 这趟' + rules.scene + '（' + scope + '）。\n' +
    ruleText(rules) + '\n' + proof + lacks + '\n按这个范围查吗？';
}

export function conclusion(run: Analysis) {
  if (run.status === '数据不足') return '现有记录不足以判断这趟运输的风险。';
  if (run.status === '无命中') return '在本次已覆盖数据和规则内未发现匹配风险。';
  if (run.status === '已取消') return '已停止分析。下面只保留停止前核对过的内容。';
  if (run.status === '失败') return '这次分析中断了，已返回的结果不完整。';
  if (run.status === '部分结果') return '我先找到了这些线索，还在核对其他记录。';
  const high = run.findings.filter(f => f.priority === '优先核查').length;
  const other = run.findings.filter(f => f.priority === '需关注').length;
  if (high) return '我建议先核查 ' + high + ' 处停靠' + (other ? '，另有 ' + other + ' 处需要关注' : '') + '。';
  return '有 ' + other + ' 处需要进一步核实。';
}

export function narrative(f: Finding, rules: Rules) {
  const e = f.event;
  const at = clock(e);
  if (e.kind === '缺口') return at + ' 没有有效定位。这 ' + duration(e) + ' 分钟里车辆是否停过，暂时无法判断。';
  if (e.kind === '经过') return at + ' 车辆一直在行驶，只是经过这里，不算异常停车。';
  if (f.priority === '已有解释') return at + ' 的停靠有依据。' + f.business + '，暂不列为异常。';
  if (f.priority === '优先核查') return at + '，车辆' + f.summary + f.business;
  if (e.kind === '停车' && f.priority === '关注区域') {
    const reason = !longEnough(e,rules) ? '不符合停车' + timeRule(rules) + '的条件' : '不在这次划定的范围内';
    return at + ' 停了 ' + duration(e) + ' 分钟，' + reason + '，这次不列为重点。';
  }
  return at + '，' + f.summary;
}

export function guidance(run: Analysis) {
  if (run.rules.area === '仅风险点' && !run.context.boundaries.some(b=>b.privatePoint)) {
    return '这条线路还没有已确认的风险点。请先标注地点，或在知识库确认已有线索，再重新核查。';
  }
  const first = run.findings.find(hit);
  if (!first) return run.status === '数据不足' ? '请补充本单的承运时段和有效定位，再重新核查。' : '';
  return (run.rules.scene === '固废运输' ? '仅凭现有记录不能确认发生倾倒。' : '') + '建议先' + first.advice +
    (run.rules.action ? '\n按线路规则，核实后建议' + run.rules.action + '。' : '');
}
