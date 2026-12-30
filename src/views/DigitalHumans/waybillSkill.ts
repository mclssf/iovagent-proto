import {filterOptions,type Scope} from './waybillData';
export function applyFilter(scope:Scope,text:string){
  const reset=/全部运单|所有运单|取消筛选|清空筛选|取消风险筛选|全部风险/.test(text);
  if(reset)Object.assign(scope,{risk:undefined,event:undefined,status:undefined,abnormal:false});
  const sample=filterOptions;
  let matched=reset;
  for(const [key,values] of [['risk',sample.risk],['status',sample.status],['event',sample.types]] as const){
    const found=values.find(v=>text.includes(v));
    if(found){scope[key]=found;matched=true;}
  }
  if(/仅异常|只看异常|异常运单/.test(text)){scope.abnormal=true;matched=true;}
  if(scope.risk==='无风险'){scope.abnormal=false;scope.event=undefined;}
  return matched;
}

export const scenes = {
  经营汇报: { codes:[1,6,7], fields:['运单号','运单状态','风险状态'], tone:'商务蓝', dark:true },
  实时监控: { codes:[2,23,7,31], fields:['运单号','车牌号','运单状态','风险状态','异常类型'], tone:'青绿', dark:false },
  异常复盘: { codes:[31,30,29], fields:['运单号','异常类型','车牌号'], tone:'紫色', dark:false },
  发货运营: { codes:[1,17,19], fields:['运单号','起始地企业','运单状态'], tone:'商务蓝', dark:false },
  承运线路分析: { codes:[24,21,22], fields:['运单号','承运商','起始省','目的省'], tone:'琥珀橙', dark:false },
  综合分析: { codes:[1,6,7], fields:['运单号','车牌号','运单状态'], tone:'青绿', dark:false }
} as const;
export type Intent = {
  scene:keyof typeof scenes;
  audience:string;
  appearanceSet?:boolean;
};


export const missingFieldNotice='暂不支持该指标，如需添加请联系大卡数字人团队。';
export const snapshotNotice='运单状态会随运输进度变化，目前只能统计进入报表时的状态。请改为查看当前运单，例如“查看当前在途运单数”。';
export function checkSnapshotRequest(text:string){
  const request=text
    .replace(/(?:删除|移除|取消|去掉|不要|无需|关闭)(?:统计周期|时间范围|日期范围)(?:筛选)?/g,'');
  if (/\bT(?:32|33|34)\b|趋势|走势|同比|环比|增长率|增幅|时间序列|折线图|每(?:周|月|年)\s*(?:的)?\s*运单(?:数|量)|(?:近|过去)\s*[\d一二三四五六七八九十两]+\s*(?:个)?\s*(?:周|月|年)\s*(?:度)?\s*运单(?:数|量)/i.test(request))throw Error(missingFieldNotice);
  const date=/\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}月\d{1,2}[日号]|指定日期|历史时点/;
  const duration=/[\d一二三四五六七八九十两半]+\s*个?(?:小时|天|日|星期|周|月|季度|年)|一段时间|一段时期|某段时间/;
  const relative=/今天|今日|当天|昨天|昨日|前天|(?:本|这|上上?|下|去|今)个?(?:自然)?(?:星期|周|月|季度|年)|(?:每|各)(?:天|日|周|月|年)的?(?:在途|已完成|高风险|异常|运单状态)/;
  const history=/[日周月季年]报|按(?:天|日|周|月|年)(?:统计|汇总|分组)|统计周期|时间范围|日期范围|历史状态|历史快照|历史在途|历史风险|历史运单状态|同比|环比/;
  if([date,duration,relative,history].some(pattern=>pattern.test(request)))throw Error(snapshotNotice);
}

export function reportRequest(text:string){
  const timed=/(?:不要|取消|停止|关闭|开启|设置|改为|改成)?(?:每隔?|隔|定时|定期|自动|手动|实时|按)\s*(?:[\d一二三四五六七八九十两半]+\s*)?(?:秒钟?|分钟?|小时|天|日|周|月|年)?(?:的)?(?:早上|上午|下午|晚上|凌晨)?(?:\d+[:：点]\d*分?)?\s*(?:自动|定时)?(?:更新|刷新|同步)(?:一次)?(?:数据)?/g;
  const interval=/(?:更新|刷新)(?:周期|频率|间隔)(?:为|改为|设为)?每?\d*(?:秒|分钟|小时|天|周|月)?/g;
  const cleaned=text.replace(timed,'').replace(interval,'')
    .replace(/(?:展示|显示|添加|增加|去掉|移除|取消|不要|设置)?\s*(?:报表)?(?:更新|刷新)(?:时间|安排|计划|机制)/g,'');
  checkSnapshotRequest(cleaned);
  if(cleaned===text)return text;
  const request=cleaned.split(/[，,。；;\n]/)
    .map(s=>s.trim()).filter(s=>s&&!/^(?:请|把|将|帮我|设置|改为|改成|的|图表|指标|报表|明细|运单明细|列表|运单列表|看板|并且|并)+$/.test(s))
    .join('，');
  if(!request)throw Error('报表仅在进入时查询一次。');
  return request;
}

function detectScene(text:string):Intent['scene']|undefined {
  if(/实时(?:监控|监测|大屏|跟踪|追踪|风险|盯|看|查看|关注|展示)|监控大屏|值班|盯盘|监控型|随时看|动态监控|监控运单|监控在途|调度室|指挥中心/.test(text))return '实时监控';
  if(/复盘|回顾|哪些异常|出过什么异常|发生过什么异常/.test(text))return '异常复盘';
  if(/汇报|晨会|早会|月会|周会|大屏|经营报告/.test(text))return '经营汇报';
  if(/发货|发运|发了多少|发出多少|发了几单|发了哪|发出几单|发单量|发了几票/.test(text))return '发货运营';
  if(/承运商|线路分析|线路运输|路线分析|线路对比/.test(text))return '承运线路分析';
  if(/领导|管理层|总经理|老板|董事长/.test(text))return '经营汇报';
  if(/异常分析|异常事件|异常情况|异常类型|异常看板|异常运单/.test(text))return '异常复盘';
}
export function inferIntent(text:string, previous?:Intent):Intent {
  const audience=/值班|调度员/.test(text)?'值班调度':/领导|总经理|管理层|老板|董事长/.test(text)?'管理层':
    /运营人员|运营分析师/.test(text)?'运营人员':previous?.audience||'';
  const overrides=Object.keys(scenes).find(name=>text==='改为'+name) as Intent['scene']|undefined;
  const scene=overrides||(previous&&/新增|添加|增加|去掉|移除|字段/.test(text)?previous.scene:detectScene(text))||previous?.scene||'综合分析';
  return {
    scene,audience,
    appearanceSet:previous?.appearanceSet
  };
}
