import { wasteSkills } from './waste/workflows';

const prompts:Record<string,string>={
  ...Object.fromEntries(wasteSkills.map(s => [s.id, s.prompt])),
  'history-business-quality':'请使用历史业务质量分析专家，查询上传车辆列表在指定时间内的历史轨迹。请上传包含车牌号、车牌颜色、开始时间和结束时间的车辆列表。',
  'vehicle-location-query':'请查询车辆【车牌号】的当前位置、行驶方向和最后定位时间。',
  'vehicle-trace-query':'请查询车辆【车牌号】从【开始时间】到【结束时间】的行驶轨迹。',
  'route-risk-expert':'帮我处理一下今天的在途预警，挑出真有风险的运单并说明依据。',
  'parking-event-expert':'请核验车辆【车牌号】最近一次异常停车，列出地点、时长和处置建议。',
  'delivery-sla-expert':'请核对运单【运单号】的预计到达时间，判断是否可能延误。',
  'spreadsheet-waybill':'请解析我上传的运单表格，核对必填字段并导入当前项目。',
  'operations-logistics-sheet':'请填写我上传的运单表格，补全车辆位置、在途状态和预计到达时间。',
  'logistics-route-planning':'请规划从【装货地】到【卸货地】的运输路线，并对比候选方案。',
  'waybill-data-correction':'请核对运单【运单号】的字段，列出需要修正的内容及理由。',
  'operations-sms-notification':'请为运单【运单号】起草异常通知短信，先让我确认收件人和内容。',
};
export function recommendedSkillPrompt(skill:{id:string;name:string;type?:string;description?:string}) {
  return prompts[skill.id] ?? (skill.type==='data'
    ? '请使用「'+skill.name+'」核对当前项目可读取的运单数据，列出所需字段和缺失信息。'
    : '请使用「'+skill.name+'」处理当前项目的【运单号或车辆】'+(skill.description?'，'+skill.description.replace(/[。；]$/,''):'')+'。');
}
