import type {Board,Design,Message,PlanRow} from './model';
import {makeBoard,copy,fieldKeys,type Field} from './model';
import { describeStyle, initialStyle, readAppearance, styleSections, type PageStyle } from './pageStyle';
import {library} from './waybillMetrics';
export {library};
import {inferIntent,scenes,applyFilter,checkSnapshotRequest,missingFieldNotice} from './waybillSkill';

export interface Requirement {code?:number;name:string;rule:string;confirmed:boolean; access?:string; assessedAt?:string; ratioOf?:number; column?:boolean}
function scene(name: string, codes: number[], fields: Field[], tone: PageStyle['tone'], columns: number) {
  const style = { ...initialStyle(), tone, columns, stripes:true, rank:codes.includes(20) ? '棒棒糖图' as const : '横向条形图' as const };
  const metrics = codes.map(code => standard(code).name);
  const {layout, charts} = styleSections(style,codes);
  const logic = codes.map(c => library[c-1].rule).join('；');
  return {
    name, codes, fields, style, summary: metrics.slice(0, 3).join('、'),
    text: '帮我生成' + name + '，展示' + metrics.join('、') +
      '。' + logic + '。附运单列表，字段为' + fields.join('、') +
      '。页面采用' + layout + '。' + (charts ? charts + '。' : '')
  };
}
export const promptGroups = [
  {
    title: '在途总览与风险监控',
    cards: [
      scene('运单汇总分析看板', [1,2,3,4,5,6,23], ['运单号','运单状态','监听状态'], '青绿', 2),
      scene('风险运单看板', [7,8,9,29], ['运单号','车牌号','风险状态','异常类型'], '琥珀橙', 2),
      scene('发货情况看板', [1,17,19], ['运单号','起始地企业','运单状态'], '商务蓝', 1),
      scene('异常事件看板', [31,30,29], ['运单号','异常类型','车牌号'], '紫色', 2)
    ]
  },
  {
    title: '车辆承运与线路分析',
    cards: [
      scene('车辆入网看板', [10,11,12,13], ['运单号','车牌号','是否入网'], '青绿', 2),
      scene('车辆承运看板', [16,15,14], ['运单号','车牌号','籍贯省','地市'], '琥珀橙', 2),
      scene('收货情况看板', [1,18,20], ['运单号','目的地企业','运单状态'], '商务蓝', 1),
      scene('线路运输看板', [1,21,22,24], ['运单号','车牌号','起始省','起始市','目的省','目的市','承运商'], '紫色', 3)
    ]
  }
];
// Volume windows follow the business cadence of each template: weekly dispatch,
// monthly project operations, and annual route planning.
type PromptCard = (typeof promptGroups)[number]['cards'][number];
function boardFromCard(card: PromptCard, name = card.name): Board {
  const board = makeBoard('waybill', name);
  board.format = '报表及运单列表';
  board.fields = [...card.fields];
  board.requirements = card.codes.map(standard);
  board.appearance = { ...card.style };
  board.intent = { ...inferIntent(card.name), appearanceSet: true };
  board.scope = {};
  board.reviewed = false;
  return board;
}
export function standard(code:number):Requirement{
  const {name,rule}=library[code-1];
  return {code,name,rule,confirmed:false};
}
export function categoryFor(name:string){
  if(/风险|异常|超时|偏航|预警|离线|丢失|破损|货损|报警|违规|违章/.test(name))return library[6].topic;
  if(/线路|路线|承运商|起点|终点|发货|收货|起始|目的地|货主|企业/.test(name))return library[16].topic;
  if(/里程|时长|运单|到达|准时|签收|在途|发车|装货|完成|运输|运费|货值|件数|重量/.test(name))return library[0].topic;
  if(/车|司机|驾驶|入网|承运/.test(name))return library[11].topic;
  return '';
}
export function alternatives(name:string,topic:string,excluded:string[]=[]){
  const score=(candidate:string)=>{
    const pairs=Array.from(name).slice(1).map((_,i)=>name.slice(i,i+2));
    return pairs.reduce((n,pair)=>n+Number(candidate.includes(pair)),0);
  };
  return library.filter(m=>m.topic===topic&&m.name!==name&&!excluded.includes(m.name)).sort((a,b)=>score(b.name)-score(a.name)).slice(0,3);
}
export function available(m:Requirement){
  if(!m||!Number.isInteger(m.code)||m.ratioOf!=null||m.assessedAt||m.access)return false;

  const entry=library[(m.code||0)-1];
  return !!entry && m.name===entry.name && m.rule===entry.rule;
}
export function ready(d:Design){
  return d.boards.length > 0 && d.boards.every(b => b.kind === 'waybill' && !('binding' in b && b.binding) && b.fields?.every(f=>detailField(f))!==false &&
    (b.format === '列表' || b.format === '报表' || b.format === '报表及运单列表') && !!b.requirements && validRows(b.requirements));
}
export const publishable=ready;
const aliases: Record<string,number>={'异常事件数(分类型)':30,'车辆籍贯分布':14,'起点企业及发货运单数':19,'终点企业及收货运单数':20,'省际线路':21,'城市线路':22,'承运商及承运运单数':24,'总运单数':1,'运单量':1,'运单数量':1,'在途单量':2,'高风险单量':7,'异常分布':29,'异常类型分布':29,'平均运输时长':28,'平均运输里程':26,'运输总里程':25,'运输总时长':27,'承运商排名':24};
export function lookup(name: string) {
  const key = name.trim().replace(/^[「『【“《]|[」』】”》]$/g,'').trim().replace(/（/g,'(').replace(/）/g,')').replace(/^t(?=\d{2}$)/,'T');
  if(/^T\d{2}$/.test(key))return library.findIndex(m=>m.id===key)+1;
  return (Object.prototype.hasOwnProperty.call(aliases, key) ? aliases[key] : 0) ||
    library.findIndex(m => m.name === key) + 1;
}

export function validRows(rows: Requirement[]) {
  return rows.length > 0 && rows.every(available) &&
    new Set(rows.map(m => lookup(m.name) || m.name.trim())).size === rows.length;
}

// Keep the default local until an application-generation skill is connected.
function assertDashboard(text:string){
  // Templates quote the approved T16 division rule verbatim.
  const formulaRequest=text.split(library[15].rule).join('');
  if(/自定义(?:指标|字段|列|公式)|计算公式|修改口径|调整口径|[÷×]|(?:指标|公式|率|占比)\s*[=＝]/.test(formulaRequest))throw Error(missingFieldNotice);
  if(/审批流|工作流|自动派单|发送|推送|提醒|机器人|录单|下单|编辑运单|删除运单(?!总数|数量|量)|写回|门户|游戏|地图应用|实时地图|定时任务|长任务|自动调度|自动预警|运单详情|详情页|独立应用/.test(text)){
    throw Error('当前仅支持生成看板，可在看板中展示只读运单表。');
  }
}
function templatePlan(text: string, project: string, name: string, group = 0) {
  const request = text.trim();
  const cards = promptGroups.flatMap(g => g.cards);
  const matched = cards.find(t => (request || name).includes(t.name));
  const fallback = matched || promptGroups[group]?.cards[0] || cards[0];
  if (!request) return boardFromCard(fallback, name);
  const styleOnly = readAppearance(request) && !/指标|展示|统计|运单数|运单号|车牌|增加|添加|移除|列表字段/.test(request);
  if (!request.includes('。附运单列表，字段为') &&
      (matched || styleOnly || /^(运单看板|运单报表|按默认设置生成)$/.test(request)) &&
      !/展示|指标|包括|包含|新增|增加|移除|添加|去掉|数量|占比|运单数|时长|里程|金额|率/.test(request)) {
    const base = boardFromCard(fallback, name);
    const adjustment = request.replace(matched?.name || '按默认设置生成','')
      .replace(/请|帮我|生成|制作|做一个|一个|的|运单看板|运单报表/g, '').trim();
    if (!adjustment) return base;
    return parseRequest(adjustment,project,base);
  }
  return parseRequest(request, project);
}


export function createPlan(text:string, project:string, name:string, group=0, template=''){
  const input=text.trim();
  checkSnapshotRequest(input||name);
  assertDashboard(input||name);
  const basedOnCard=!!template&&input.startsWith(template);
  const description=basedOnCard?input.slice(template.length).trim():input;
  const intent=inferIntent(description||(!input?name:''));
  const card=promptGroups.flatMap(g=>g.cards).find(c=>input?c.text===input:name.includes(c.name));
  if (card) return boardFromCard(card, name);
  const scene=scenes[intent.scene];
  const specific=intent.scene!=='综合分析';
  let board:Board;
  if(basedOnCard){
    const original = promptGroups.flatMap(g => g.cards).find(c => c.text === template);
    board = original ? boardFromCard(original, name) : parseRequest(template, project);
    if(description)board=adjustPlan(description,project,board);
    board.intent={...board.intent,appearanceSet:true};
  }else if(!specific||input.includes('。附运单列表，字段为')){
    board=templatePlan(input,project,name,group);
    board.intent={...intent,appearanceSet:!!readAppearance(input)};
  }else{
    const source=description||name;
    const subject=source+' '+name;
    const exception=/异常|事件/.test(subject)&&intent.scene!=='实时监控';
    const codes=exception?[31,30,29]:/风险/.test(subject)&&intent.scene!=='实时监控'?[7,8,9,29]:scene.codes;
    const fields:Field[]=exception?['运单号','异常类型','车牌号']:[...scene.fields];
    const metricWords=/运单数|运单量|事件数|车辆数|排名|分布|占比|率|里程|金额|时长|自定义指标/;
    // Parse business terms separately so the audience cannot become unfinished metrics.
    const explicit=source.match(/(?:展示|显示|包括|包含|指标为|指标[:：]|统计以下)([^。；;]+)/)?.[1]
      ||source.match(/(?:关注|查看|看(?!板))([^。；;]+)/)?.[1];
    const requested=!!explicit&&(/展示|显示|指标[:：]|指标为|包括|包含/.test(source)||metricWords.test(explicit));
    const base=makeBoard('waybill',name);
    base.format='报表及运单列表';
    base.fields=fields;
    base.scope={};
    base.requirements=codes.map(standard);
    base.reviewed=false;
    base.appearance={...initialStyle(),tone:scene.tone,dark:scene.dark,dense:intent.scene==='实时监控',columns:2,stripes:true};
    if(intent.scene==='经营汇报'&&!/列表|明细|清单/.test(source))base.format='报表';
    const appearance=readAppearance(source,base);
    base.intent={...intent,appearanceSet:!!appearance};
    if(appearance)base.appearance=appearance;
    const columns=source.match(/(?:列表|明细|清单)[，,]?(?:字段为|字段包括|显示|展示|包括|包含|字段[:：])([^。，,；;\n]+)/)?.[1];
    if(columns){
      const requestedFields=columns.split(/[、和]/).map(f=>f.trim()).filter(Boolean);
      const known=requestedFields.map(detailField).filter((f):f is Field=>!!f);
      base.fields=known.length?known:['运单号'];
      for(const name of requestedFields.filter(f=>!detailField(f)))base.requirements.push({name,rule:'',confirmed:false,column:true});
    }
    const filter=source.match(/(?:只看|仅看|筛选)[^，,。；;]+/);
    if(filter)applyFilter(base.scope,filter[0]);
    assertDashboard(source);
    const parts=(requested&&explicit?explicit:source).split(/[，,。；;\n]/);
    const names=parts.filter(part=>{
      if(lookup(part.trim())||/新增|增加|添加/.test(part))return true;
      if(/字段为|字段包括|明细字段|列表字段|刷新|更新/.test(part))return false;
      if(!requested&&/(?:率|占比)(?:看板|报表)?$/.test(part.trim()))return true;
      if(/汇报|早会|月会|值班|大屏|看板/.test(part))return false;
      if(!requested)return metricWords.test(part);
      return !readAppearance(part)&&!/^的?(?:异常情况|运输情况|运营情况|发货情况|运输状况|风险情况|实时风险|异常事件|异常|运单|在途和高风险运单)$/.test(part.trim());
    });
    if(names.length){
      const parsed=parseRequest('生成运单看板，展示'+names.join('、'),project);
      const fieldOnly=names.every(part=>part.split(/[、和]/).every(f=>detailField(f.trim())));
      if(fieldOnly){
        base.fields=parsed.fields;
        base.format='报表及运单列表';
      }else{
        if(requested)base.requirements=base.requirements.filter(m=>m.column);
        for(const m of parsed.requirements){
          if(!base.requirements.some(r=>r.name===m.name))base.requirements.push(m);
        }
      }
    }
    board=base;
  }
  return board;
}

type MetricChange = { mode: 'add' | 'remove'; target: string; explicit: boolean };
const addVerb = /^(?:新增|增加|添加|补充|加入|加上|加)/;
const removeVerb = /^(?:取消显示|不再显示|不显示|不要显示|去掉|去除|删掉|删去|删除|移除|减少|不要|不看)/;
const editorContext = /^(?:在|从|给|为)(?:当前|这个|该|我的)?(?:看板|报表|页面)(?:上|里|中)?/;
const nonMetricTarget = /^(?:筛选|统计周期|时间范围|日期范围|(?:(?:运单)?列表|表格|图表|字段|明细字段)(?:$|[：:]))/;
const targetSplit = /[、，,；;\n]|以及|和|与/;

function readMetricChange(part: string): MetricChange | undefined {
  const body = part.trim().replace(/^(?:请帮我|请|帮我|麻烦|我想|能否|可以|再|继续|把|将|\s)+/, '')
    .replace(editorContext, '').trim();
  const leading = body.match(addVerb) || body.match(removeVerb);
  const trailing = leading ? undefined : /^(.+?)(?:从(?:当前|这个|该)?(?:看板|报表|页面)(?:上|里|中)?)?(?:去掉|去除|移除|删除|删掉)[!！?？]*$/.exec(body)?.[1];
  if (!leading && !trailing) return;
  const raw = (leading ? body.slice(leading[0].length) : trailing ?? '').trim();
  const target = raw.replace(/^[:：\s]+/, '').replace(/^(?:一项|一个|以下|这些|推荐|统计|看板|报表)*指标(?:为)?[：:\s]*/, '')
    .replace(/(?:到|在)(?:当前|这个|该)?(?:看板|报表|页面)(?:上|里|中)?$/, '')
    .replace(/(?:可以吗|好吗|吧|吗)?[!！?？]*$/, '').trim();
  const explicit = raw.includes('指标');
  if (!explicit && (nonMetricTarget.test(target) || readAppearance(part))) return;
  if (!target) throw Error('请指定要增加或移除的指标。');
  return { mode: leading && addVerb.test(leading[0]) ? 'add' : 'remove', target, explicit };
}

function readMetricChanges(text: string) {
  const changes: MetricChange[] = [], other: string[] = [];
  let active: MetricChange | undefined;
  const parts = text.replace(/(?:并且|同时|然后|并|以及|和)(?=(?:再|把|将)?(?:新增|增加|添加|加上|去掉|去除|删掉|删去|删除|移除|减少|取消显示|改为|改成))/g, '，')
    .split(/([，,。；;\n]+)/);
  for (let i = 0; i < parts.length; i += 2) {
    const part = parts[i].trim();
    if (!part) continue;
    const change = readMetricChange(part);
    if (change) {
      active = change;
      changes.push(change);
    } else if (active && /^[，,]+$/.test(parts[i - 1] || '') && !readAppearance(part) &&
      !/^(?:改为|改成|只看|仅看|只显示|只保留|仅显示|筛选|取消筛选|请筛选|(?:列表|明细)?字段)/.test(part)) {
      active.target += '、' + part;
    } else {
      active = undefined;
      other.push(part);
    }
  }
  return { changes, other: other.join('，') };
}

function applyMetricChanges(next: Board, changes: MetricChange[]) {
  let updated = false;
  for (const { mode, target, explicit } of changes) {
    const fullName = (name: string) => name.trim().replace(/^[「『【“《]|[」』】”》]$/g, '').replace(/(?:这个|的)?指标$/, '').trim();
    const protectedName = library.reduce((text, m) => text.split(m.name).join(m.name.replace(/、/g, '﹑')), target.replace(/（/g, '(').replace(/）/g, ')'));
    const names = lookup(fullName(target)) ? [fullName(target)] : protectedName.split(targetSplit)
      .map(name => fullName(name.replace(/﹑/g, '、').replace(/^(?:一项|一个|个|以下|以及|及|指标[：:]?)+/, ''))).filter(Boolean);
    if (!names.length) throw Error(missingFieldNotice);
    for (const name of names) {
      const code = lookup(name);
      if (!code) {
        const field = !explicit && detailField(name);
        if (!field) throw Error(missingFieldNotice);
        const fields = next.fields ?? [];
        if (mode === 'add') {
          if (!fields.includes(field) || next.format === '报表') {
            appendFields(next, [field]);
            updated = true;
          }
        } else if (fields.includes(field)) {
          if (fields.length === 1) throw Error('请至少保留一个列表字段。');
          next.fields = fields.filter(item => item !== field);
          updated = true;
        }
      } else if (mode === 'add') {
        if (!next.requirements.some(metric => metric.code === code)) {
          appendFields(next, [name]);
          updated = true;
        }
      } else if (next.requirements.some(metric => metric.code === code)) {
        next.requirements = next.requirements.filter(metric => metric.code !== code);
        updated = true;
      }
    }
  }
  if (!next.requirements.length && changes.some(change => change.mode === 'remove')) throw Error('请至少保留一项指标。');
  return updated;
}

export function adjustPlan(text:string,project:string,old:Board){
  checkSnapshotRequest(text);
  assertDashboard(text);
  const { changes, other } = readMetricChanges(text);
  if (changes.length) {
    const next = copy(old);
    const updated = applyMetricChanges(next, changes);
    if (other) return adjustPlan(other, project, next);
    if (!updated) throw Error(changes.some(change => change.mode === 'remove')
      ? '当前看板未包含要移除的内容。' : '这些内容已在当前看板中。');
    next.reviewed = false;
    return next;
  }
  const intent=inferIntent(text,old.intent);
  if(/^改为/.test(text)&&text.slice(2)===old.intent?.scene)return copy(old);
  const next=copy(old);
  next.scope||={};
  const style=readAppearance(text,old);
  if(intent.scene!==old.intent?.scene&&intent.scene==='实时监控'&&old.format==='报表'){
    next.format='报表及运单列表';
    next.fields=[...new Set([...(next.fields||[]),...scenes.实时监控.fields])];
  }
  if(intent.scene!==(old.intent?.scene||'综合分析')&&!intent.appearanceSet){
    const preset=scenes[intent.scene];
    next.appearance={...initialStyle(old),tone:preset.tone,dark:preset.dark,dense:intent.scene==='实时监控'};
  }
  if(style){
    next.appearance=readAppearance(text,next);
    intent.appearanceSet=true;
  }
  next.intent=intent;
  // Keep audience and style instructions out of the metric matcher.
  const change=text.split(/[，,。；;\n]/).filter(part=>{
    if(!part.trim())return false;
    if(/^改为/.test(part)&&part.slice(2)===intent.scene)return false;
    if(/^(?:页面)?(?:样式|风格|主题|配色)/.test(part)&&readAppearance(part))return false;
    if(/新增|增加|添加|移除|去掉|只看|筛选|字段|指标|展示|只保留|仅看/.test(part))return true;
    if(readAppearance(part))return false;
    const update=inferIntent(part);
    return update.scene==='综合分析'&&!update.audience;
  }).join('，');
  if(change){
    const additions=fieldAdditions(change,next);
    if(!additions)return parseRequest(change,project,next);
    if(!additions.length)throw Error('这些内容已在当前看板中。');
    if(appendFields(next,additions))throw Error(missingFieldNotice);
    return next;
  }
  if(!style&&JSON.stringify(next)===JSON.stringify(old))throw Error('请描述需要调整的指标、统计范围或风格。');
  next.reviewed=false;
  return next;
}

export function parseRequest(text:string,project:string,old?:Board){
  if(/运单详情|详情页|查看详情|应用程序|独立应用/.test(text.replace(/(?:不要|去掉|去除|移除|不带|无需)(?:运单详情页?|详情页|查看详情|独立应用)/g,'')))throw Error('当前仅支持生成看板，可在看板中展示只读运单表。');
  checkSnapshotRequest(text);
  const original = text;
  // Read prose from a copied template. Preserve metric names containing enumeration punctuation.
  const detail = text.match(/。附运单列表，字段为([^。\n]+)/);
  let logic = '';
  if (detail) {
    const [main,...rules] = text.slice(0,detail.index).split('。');
    logic = rules.join('。');
    const rest = text.slice(detail.index+detail[0].length);
    const filter = (logic + rest).match(/(?:只看|仅看|仅显示)[^，。；\n]+/)?.[0] || '';
    const additions = Array.from(rest.matchAll(/(?:新增|增加|添加)(?:指标)?([^，。；\n]+)/g)).map(m=>m[1]);
    const primary = filter + (filter?'，':'') + main;
    text = [primary,...additions].join('、') + detail[0];
  }
  const [body, ...styleSections] = text.split(/(?:页面风格|页面样式|风格要求|样式要求)\s*[:：]/);
  assertDashboard(body);
  text = body.replace(/[^，,。；;\n]+/g, part => {
    if (/展示|指标|运单数|生成|字段为/.test(part) || !readAppearance(part)) return part;
    return '';
  }).replace(/^[，,。；;\s]+|[，,。；;\s]+$/g, '');
  const appearance = readAppearance(original,old);
  if (styleSections.length && !readAppearance(styleSections.join('，'))) throw Error('未识别页面风格，请说明配色、布局或图表样式。');
  if (old && appearance && !text.trim()) return { ...copy(old), appearance, reviewed:false };
  text = text.replace(/车牌(?!号)/g, '车牌号').replace(/(只显示|只保留|展示|添加|增加|去掉|移除)(?:以下)?字段[：:]?/g, '$1');
  const [request, columns] = text.split(/(?:。附运单列表，|(?<=列表)[，,。]?)字段(?:为|包括|是|[:：])/);
  text = request;
  const list=/列表|清单|明细/.test(text);
  const report=/报表|看板|统计表/.test(text);
  const b=old?copy(old):makeBoard('waybill',list?'运单列表':'运单报表');
  b.format=columns||list||(!report&&old?.format==='报表及运单列表')?'报表及运单列表':'报表';
  b.scope={...b.scope};
  const fields = sourceFields.filter(f => text.includes(f) &&
    !library.some(m => m.name.includes(f) && text.includes(m.name) && !text.replace(m.name,'').includes(f)));
  if (fields.length) {
    const current = b.fields || recommendedFields(text);
    b.fields = /去掉|移除/.test(text) ? current.filter(f => !fields.includes(f)) :
      /只显示|只保留/.test(text) ? fields : [...new Set([...current,...fields])];
    if (!b.fields.length) throw Error('请至少保留一个列表字段。');
  }
  if (!b.fields) b.fields = recommendedFields(text);
  if (old && !fields.length && /风险|异常|车辆|承运|里程/.test(text) && b.format === '报表及运单列表' && !/去掉|移除/.test(text)) {
    b.fields = [...new Set([...b.fields, ...recommendedFields(text)])];
  }
  const missingColumns:string[]=[];
  if (columns) {
    const requested = columns.split('。')[0].split(/[、，,]/).map(f => f.trim());
    missingColumns.push(...requested.filter(f=>f&&!sourceFields.includes(f as Field)));
    b.fields = requested.filter(f=>sourceFields.includes(f as Field)) as Field[];
    if(!b.fields.length)b.fields=['运单号'];
  }
  if (logic) b.logic = logic;
  if (appearance) b.appearance = appearance;
  const filter=text.replace(/^(?:请|帮我|生成|创建|一个|当前|现在|的|\s)+/,'').split(/[，,。；;]/).filter(x=>/只看|仅看|仅显示|筛选|取消筛选|全部运单|异常运单列表|重点关注|重点查看/.test(x)||/^(高风险|低风险|无风险|在途|已完成)运单(列表|清单|明细)/.test(x)).join(' ');
  if(filter)applyFilter(b.scope,filter);
  const items:Requirement[]=b.requirements||[];
  const found:Requirement[]=missingColumns.map(name=>({name,rule:'',confirmed:false,column:true}));
  const raw = text.replace(/^.*?(?:字段为|字段包括|字段是|展示|显示以下|包括|包含|统计以下|指标为|增加|添加|新增|去掉|移除)/s, '');
  const normalized = library.reduce((value,m) => value.split(m.name).join(m.name.replace(/、/g,'﹑')),raw);
  for (const chunk of normalized.split(/[，,、；;。\n]|以及|和|与/)) {
    const part = chunk.trim().replace(/﹑/g,'、')
      .replace(/^(?:请|帮我|改为|改成|我想要?|我要|生成|创建|一个|一份|制作|统计|查询|查看|当前|现在|的|字段为|字段|指标|新增|添加|[:：\s])+/, '')
      .replace(/的?(报表|看板|统计表|列表|清单|明细|指标)$/, '').trim();
    if (!part || fields.includes(part as Field) || /^(改成|换成|采用|使用|改为)?(商务蓝|蓝色|简洁|紧凑|默认)(风格|样式)?$/.test(part) || /^(运单|运单监控|异常运单监控|异常运单|运输概况|运单运营|只看.*|仅看.*|只保留.*|只显示.*|重点关注.*|重点查看.*|筛选.*|全部运单|取消筛选|按.*分组)$/.test(part) || (raw === text && filter.includes(part) && !lookup(part))) continue;
    const code = lookup(part);
    if (code) found.push(standard(code));
    else if (list || report || raw !== text || /指标|率|占比|总数|次数|单量|金额|分布|均值|时长|里程|排名/.test(part)) {
      found.push({name:part,rule:'',confirmed:false});
    }
  }
  if(!old&&!list&&!report&&!found.length)throw Error('仅支持生成看板，例如“生成当前高风险运单列表”。');
  if (!old && !found.length) {
    found.push(standard(1));
    if (b.scope.abnormal) found.push(standard(29));
    if (b.scope.risk === '高风险') found.push(standard(7));
  }
  if(old && b.format!==old.format && /^运单(报表|列表)$/.test(old.name))b.name='运单'+b.format;
  if(/去掉|移除/.test(text))b.requirements=items.filter(m=>!found.some(n=>n.name===m.name));
  else{
    for(const m of found)if(!items.some(n=>n.name===m.name))items.push(m);
    b.requirements=items;
  }
  if(!b.requirements.length)throw Error('请至少保留一项指标。');
  if(old&&JSON.stringify(old)===JSON.stringify(b))throw Error('请指定要新增或移除的指标，也可调整运单筛选条件。');
  b.reviewed = false;
  return b;
}
const sourceFields = (Object.keys(fieldKeys) as Field[]).filter(f =>
  library.some(m => m.formula.includes(f)) && !['起点','终点'].includes(f));
export function detailField(name:string){
  return sourceFields.find(f=>f===name);
}
export function fieldAdditions(text:string,board:Board){
  assertDashboard(text);
  // Keep the exact names of multi-part metrics together when processing a sentence.
  const command=text.trim().replace(/^(?:请|帮我|请帮我|麻烦|我想|想要|想|再|继续|给我|把|将|\s)*/,'')
    .replace(/(?:给我|为我)?(?:加上|添加|增加|新增)(?:到|在)(?:当前)?(?:看板|报表)(?:上|里|中)?[：:]/,'添加')
    .replace(/^(.+?)(?:给我)?(?:加|添加|放|放置)(?:到|在)(?:此|这个|当前)?(?:报表|看板)(?:中|上|里)?[。！!]*$/,'添加$1');
  const match=command.replace(/^(?:为|给)(?:我|当前|这个)?(?:报表|看板|大屏|页面)(?:上|中|里)?/,'').match(/^(?:请|帮我|麻烦|我想|想|再|继续|给我|可以|能否|能不能|把|将|给(?:这个)?看板|在[^，。]*?(?:中|上|里)|\s)*(?:新增|增加|添加|补充|加入|加上|加)(.+)$/);
  if(!match||/改成|改为|调整|去掉|删除|移除|筛选|风格|配色|布局|只看|图表|详情|应用|写回|发送|推送|提醒|任务|地图|审批|下单|机器人|工作流|表单/.test(match[1])||readAppearance(match[1]))return;
  const raw=match[1].replace(/(?:好吗|可以吗|可以么|吧|吗)?[。！!？?]*$/,'').trim().replace(/(?:到|至)(?:当前|这个)?(?:报表|看板|列表)(?:上|中|里)?$/,'').replace(/(?:这个|的)?(?:字段|指标)$/,'');
  const protectedName=library.reduce((s,m)=>s.split(m.name).join(m.name.replace(/、/g,'﹑')),raw);
  const names=(lookup(raw)?[raw]:protectedName.split(/[、，,；;\n]|以及|和/)).map(s=>s.trim()
    .replace(/﹑/g,'、').replace(/^(?:一个|一项|以下|运单列表中|新增|添加|增加|字段|指标|[:：\s])+/,'')
    .replace(/(?:这个|的)?(?:字段|指标)$/,'').trim().replace(/^[「『【“《]|[」』】”》]$/g,''))
    .filter(Boolean).map(name=>lookup(name)?standard(lookup(name)).name:name);
  if(!names.length)return;
  const additions=[...new Set(names)].filter(name=>!board.requirements.some(m=>m.name===name)&&
    !(board.format!=='报表'&&board.fields?.some(f=>f===name)));
  return additions;
}
export function appendFields(board:Board,names:string[]){
  let missing=false;
  for(const name of names){
    const code=lookup(name);
    const field=detailField(name);
    if(code){
      if(!board.requirements.some(m=>m.code===code))board.requirements.push({...standard(code),confirmed:true});
      if(board.format==='列表')board.format='报表及运单列表';
    }else if(field){
      board.fields=[...new Set([...(board.fields||[]),field])];
      if(board.format==='报表')board.format='报表及运单列表';
    }else missing=true;
  }
  board.reviewed=false;
  return missing;
}

function recommendedFields(text: string): Field[] {
  const base: Field[] = ['运单号','车牌号'];
  if (/风险|异常/.test(text)) return [...base,'风险状态','异常类型'];
  if (/承运|车辆|里程/.test(text)) return [...base,'承运商','行驶里程','监控时长'];
  return [...base,'运单状态','监听状态'];
}

export function related(b: Board) {
  const topics = new Set(b.requirements.filter(available).map(m => library[m.code - 1].topic));
  return library.filter(m => topics.has(m.topic) && !b.requirements.some(r => r.name === m.name))
    .slice(0,3).map(m => m.name);
}

export function scopeText(b: Board) {
  const s = b.scope;
  const filters = [s?.abnormal && '异常运单', s?.risk, s?.status, s?.event].filter(Boolean);
  return filters.join('、') || '全部运单';
}

export {missingFieldNotice};
export function retainLibraryFields(board:Board){
  const rows=board.requirements.filter(available);
  const missing=rows.length!==board.requirements.length;
  board.requirements=rows;
  return missing;
}
export function reply(b: Board) {
  if(!b.requirements.length||b.requirements.some(m=>!available(m)))return missingFieldNotice;
  return '已生成预览。可直接描述要修改的内容。';
}

export function describePlan(plan: Board): PlanRow[] {
  const scope = scopeText(plan);
  const { audience, scene = '综合分析' } = plan.intent ?? {};
  const metrics = plan.requirements?.map(m => m.name).join('、');
  const style = describeStyle(plan).split('，').filter(t => plan.format !== '报表' || !/列表/.test(t)).join('，');
  const rows: PlanRow[] = [
    { label: '使用场景', text: `${audience ? `面向${audience}，` : ''}用于${scene}。` },
    { label: '统计范围', text: `每次进入时读取当前项目的${scope}，以${plan.format}展示。` },
    { label: '统计指标', text: metrics ? `统计${metrics}。` : '暂未选择统计指标。' },
  ];
  if (plan.format !== '报表' && plan.fields?.length) {
    rows.push({ label: '明细字段', text: `展示${plan.fields.join('、')}。` });
  }
  if (style) rows.push({ label: '页面风格', text: `${style}。` });
  return rows;
}

export function planReply(board: Board, text = reply(board)): Message {
  const message: Message = { role: 'agent', text };
  if (board.requirements?.length && board.requirements.every(available)) {
    message.plan = { boardId: board.id, rows: describePlan(board) };
  }
  return message;
}
