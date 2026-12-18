import {isHistoricalAnalysisTask} from './taskTrajectory';
import {queryCompanyVehicle} from '@/api/companyVehicle';
import {parseHistoryRows} from '@/pinia/historyQuality';
import {taskRecords} from './ordinaryTasks';
import {recordValue,extractTaskPlates} from './taskInput';
import {parseVehicleQueryTimes} from './vehicleQueryTime';
import type {DailyTask} from './dailyTasks';
import type {HistoryVehicle} from './historyTypes';

export async function queryTaskTrajectory(task:DailyTask,progress:(value:{total:number;processed:number;success:number;failed:number})=>void,stopped:()=>boolean){
  const times=parseVehicleQueryTimes(task.prompt);
  const color=['黄绿双色','黄绿色','黄色','蓝色','绿色','白色','黑色'].find(v=>task.prompt.includes(v));
  const rows=taskRecords(task);
  if(!rows.length)rows.push(...extractTaskPlates(task.prompt).map(plate=>({'车牌号':plate})));
  if(!rows.length)throw new Error('缺少车辆查询条件，请补充车牌号、车牌颜色及查询时间。');
  const result:HistoryVehicle[]=[];
  for(const [index,row] of rows.entries()){
    if(stopped())break;
    const source=row.__sourceFile||'任务输入';
    const input={'车牌号':recordValue(row,['车牌号','车牌','车辆号码','车辆牌照','plate']),'车牌颜色':recordValue(row,['车牌颜色','号牌颜色'])||color,'开始时间':recordValue(row,['开始时间','轨迹开始时间','运输开始时间'])||times[0],'结束时间':recordValue(row,['结束时间','轨迹结束时间','运输结束时间'])||times[1]};
    const parsed=parseHistoryRows([input],source,isHistoricalAnalysisTask(task)),record=parsed.records[0];
    const vehicle:HistoryVehicle={id:crypto.randomUUID(),taskId:task.id,projectId:task.projectId,plate:input.车牌号,start:record?.start||'',end:record?.end||'',plateColor:input.车牌颜色,source,row:Number(row.__sourceRow)||index+2,points:[],error:parsed.issues[0]?.reason||(!input.车牌颜色?'缺少车牌颜色，未提交':'')};
    if(!vehicle.error&&record){try{const response=await queryCompanyVehicle({plate:record.plate,kind:'track',color:vehicle.plateColor,start:record.start,end:record.end});vehicle.points=response.points;vehicle.error=response.error||(!response.points.length?'未返回有效轨迹点':'');vehicle.queriedAt=response.queriedAt;vehicle.mileage=response.mileage;}catch(error){vehicle.error=error instanceof Error?error.message:'查询失败，未自动重试';}}
    result.push(vehicle);progress({total:rows.length,processed:result.length,success:result.filter(v=>v.points.length).length,failed:result.filter(v=>v.error).length});
  }
  return result;
}
