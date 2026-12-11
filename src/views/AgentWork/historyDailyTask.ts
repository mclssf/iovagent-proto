import type { DailyTask, TaskRun } from './dailyTasks';
import type { HistoryTask, HistoryVehicle, HistoryRun } from './historyTypes';

function submissionSummary(run: HistoryRun) {
  const submission = run.submission;
  if (!submission) return run.status === 'completed' ? '历史轨迹已归档。本次执行未记录业务提交回执。' : run.status === 'stopped' ? '任务已停止，尚未创建业务任务。' : '';
  const lines = [submission.businessKey ? '历史轨迹任务已提交。' : '未创建业务任务。',
    ...(submission.businessKey ? ['任务号：' + submission.businessKey] : []),
    '实际提交：' + submission.submittedCount + '辆；未提交：' + submission.rejectedCount + '辆。'];
  for (const rejected of submission.rejectedVehicles) lines.push('- ' + rejected.source + ' · 原始第 ' + rejected.row + ' 行 · ' + (rejected.plate || '车牌号缺失') + '：' + rejected.reason);
  if (submission.businessKey) lines.push('有效车辆已提交，任务系统继续处理；未提交车辆不会再次提交。');
  return lines.join('\n');
}

/** Presentation adapter: the skill submits; the task system tracks subsequent processing. */
export function historyDailyTask(task: HistoryTask, vehicles: HistoryVehicle[]): DailyTask {
  const records = vehicles.filter(v => task.vehicleIds.includes(v.id));
  const prompt = '查询本批 ' + task.vehicleIds.length + ' 辆车辆在指定时间内的历史轨迹。';
  const sources = [...new Set(records.map(v => v.source))];
  const missingColor = records.filter(v => !v.plateColor?.trim() && !task.plateColor?.trim());
  const total = task.vehicleIds.length + (task.rejectedVehicles?.length || 0);
  const stepsFor = (run?: HistoryRun) => [
    {title:'读取车辆查询条件',text:'识别附件中的车牌、车牌颜色和查询起止时间，保留来源行号。'},
    {title:'校验车辆与时间',text:'检查必填参数，按接口支持的72小时时窗查询。'},
    {title:task.example?'整理车辆轨迹':'查询公司车辆轨迹服务',text:task.example?'按车辆和查询时间整理已保存的轨迹点，检查顺序与完整性。':'使用服务端签名调用公司OpenAPI，不自动重试收费查询。'},
    {title:'归档查询结果',text:run?.status==='running'?'正在获取车辆轨迹。':task.example?'已保存轨迹点，支持在线查看和回放。':'保留接口返回的有效点、实际上报时间及查询失败原因。'},
  ];
  const runs: TaskRun[] = task.runs.map(run => {
    const submission = run.submission;
    const rejected = records.filter(v=>!v.points.length&&v.error).length;
    return {
      id: run.id, startedAt: run.started, finishedAt: run.finished || undefined,
      source: 'workbench', status: run.status === 'completed' ? rejected ? 'partial' : 'complete' : run.status,
      prompt, activeStep: run.status==='running'?2:3, nextStepAt: 0,
      steps: stepsFor(run),
      result: (run.status==='running'?'正在查询车辆轨迹。':`查询已结束。成功 ${records.filter(v=>v.points.length).length} 辆，未获取轨迹 ${rejected} 辆。`)+ '\n'+records.map(v=>v.plate+'：'+(v.error|| (v.points.length?'已获取轨迹':'待处理'))).join('\n'),
      executionMode: 'skill', skills: [{ id: 'history-track-task', name: '历史轨迹任务提交', version: '1.0.0', description: '提取车辆和时间参数，调用公司车辆轨迹服务并归档返回结果。', status: run.status === 'completed' ? 'success' : run.status === 'failed' ? 'failed' : run.status === 'stopped' ? 'stopped' : 'running' }],
      progress: { total, processed: Math.min(total, run.processed), success: records.filter(v=>v.points.length).length, failed: rejected },
      historySubmission: submission ? { ...submission, rejectedVehicles: submission.rejectedVehicles.map(item => ({...item})) } : undefined,
    };
  });
  if (!runs.length) runs.push({ id: task.id + ':pending', startedAt: task.created, source: 'workbench', status: 'ready', prompt, steps: stepsFor(), activeStep: 0, nextStepAt: 0, result: '', executionMode: 'skill', progress: { total, processed: 0, success: 0, failed: 0 } });
  return {
    id: task.id, historyTaskId: task.id, name: task.name, projectId: task.projectId,
    trigger: 'once', origin: 'workbench', createdAt: task.created, prompt, runs,
    attachments: sources.map(name => ({ name, size: 0, type: '', lastModified: task.created, rowCount: records.filter(v => v.source === name).length })),
  };
}
