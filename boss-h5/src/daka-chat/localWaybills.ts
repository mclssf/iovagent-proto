import { localDateTime, readPlate } from './conversation';
import type { Answer, Conversation } from './types';

type WaybillStatus = '待发车' | '运输中' | '在途异常' | '待签收' | '已签收';

interface LocalWaybill {
  id: string;
  projectId: string;
  status: WaybillStatus;
  origin: string;
  destination: string;
  plate: string;
  updatedAt: string;
  milestone: string;
  note: string;
}

// 仅供回环地址开发页验收，不会写入业务系统或参与 OpenAPI 请求。
const waybills: readonly LocalWaybill[] = [
  {
    id: 'CW20261228001', projectId: 'east', status: '运输中', origin: '北京通州', destination: '天津武清',
    plate: '京A12345', updatedAt: '2026-12-28T09:41:00+08:00', milestone: '车辆从北京通州发出，最近上报在张家湾镇附近',
    note: '尚未签收。该节点是历史上报，不代表车辆现在的位置。',
  },
  {
    id: 'CW20261228002', projectId: 'east', status: '已签收', origin: '江苏苏州', destination: '上海嘉定',
    plate: '苏E02851', updatedAt: '2026-12-28T15:15:00+08:00', milestone: '上海嘉定收货点已确认签收',
    note: '本次运输已完成。',
  },
  {
    id: 'CW20261228003', projectId: 'southwest', status: '待发车', origin: '四川成都', destination: '重庆江津',
    plate: '川A06437', updatedAt: '2026-12-29T08:05:00+08:00', milestone: '成都装货点完成装车，尚无发车确认',
    note: '建议在发车前确认装车交接。',
  },
  {
    id: 'CW20261228004', projectId: 'southwest', status: '在途异常', origin: '贵州贵阳', destination: '云南昆明',
    plate: '贵A08962', updatedAt: '2026-12-28T17:20:00+08:00', milestone: '运输途中出现位置上报中断，尚无到货记录',
    note: '仅凭上报中断不能判断车辆停驶；建议联系司机确认位置和预计到货时间。',
  },
  {
    id: 'CW20261228005', projectId: 'north', status: '待签收', origin: '河北石家庄', destination: '北京大兴',
    plate: '冀A07218', updatedAt: '2026-12-29T08:56:00+08:00', milestone: '车辆已到北京大兴收货点，等待收货确认',
    note: '到达不等于签收，需等待收货方确认。',
  },
  {
    id: 'CW20261228006', projectId: 'north', status: '已签收', origin: '天津武清', destination: '河北唐山',
    plate: '津A04576', updatedAt: '2026-12-28T14:48:00+08:00', milestone: '河北唐山收货点已确认签收',
    note: '本次运输已完成。',
  },
];

const supportedId = /^[A-Z0-9][A-Z0-9-]{5,39}$/i;
const labelId = /运单(?:编号|号)?\s*[:：]?\s*([A-Z0-9][A-Z0-9-]*)(?![A-Z0-9-])/i;
const bareId = /\bCW[0-9][A-Z0-9-]*\b/i;
const requestedId = (text: string) => text.match(labelId)?.[1] ?? text.match(bareId)?.[0];
const followUp = /这票|那票|这单|那单|刚才(?:那票|那单)|签收了[吗没]|签收没/;

export function localWaybillAnswer(text: string, conversation: Conversation): Answer | undefined {
  const explicit = requestedId(text);
  const otherKind = /订单/.test(text) ? '订单' : /货单/.test(text) ? '货单' : '';
  const waybillMentioned = /运单/.test(text);
  const previous = conversation.turns.at(-1)?.answer.title;
  const contextual = !explicit && !otherKind && !readPlate(text) && followUp.test(text);
  if (!explicit && !otherKind && !waybillMentioned && !contextual) return undefined;
  if (!conversation.projectId) return { title: '当前仅支持车辆查询', body: '您可以查询车辆位置和历史轨迹。此对话不查询订单或运单。' };
  if (otherKind && !waybillMentioned) return { title: `当前不支持查询${otherKind}`, body: '如需查询在途情况，请提供当前项目的运单号。' };

  const available = waybills.filter(item => item.projectId === conversation.projectId);
  if (!explicit && waybillMentioned && /哪些|多少|几[票单条]|列出|有哪些/.test(text)) {
    return {
      title: '当前项目运单',
      body: available.length ? `当前项目有 ${available.length} 票可查看的运单。` : '当前项目暂无可查看的运单。',
      facts: available.map(item => ({ label: item.id, value: `${item.status} · ${item.origin} → ${item.destination}` })),
    };
  }
  const contextId = contextual ? previous?.split(' · ')[0] : undefined;
  const id = explicit ?? (available.find(item => item.id === contextId?.toUpperCase()) ? contextId : undefined);
  if (!id || !supportedId.test(id)) return { title: '需要运单号', body: '请提供当前项目的完整运单号，我可以帮您查看在途情况和运单状态。' };
  const item = available.find(candidate => candidate.id === id.toUpperCase());
  if (!item) return { title: `${id} · 未查到运单`, body: '当前项目内未找到可查看的该运单，请核对运单号和当前项目。' };
  return {
    title: `${id} · ${item.status}`,
    body: `${item.milestone}。${item.note}`,
    facts: [
      { label: '运输线路', value: `${item.origin} → ${item.destination}` },
      { label: '承运车辆', value: item.plate },
      { label: '节点时间', value: `${localDateTime.format(new Date(item.updatedAt))}（北京时间）` },
    ],
  };
}
