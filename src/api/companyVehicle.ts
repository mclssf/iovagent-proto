import type { HistoryPoint } from '@/views/AgentWork/historyTypes';
export interface VehicleApiResult {plate:string;kind:string;points:HistoryPoint[];queriedAt:string;error:string;partial:boolean;mileage:number|null}
export async function queryCompanyVehicle(input:{plate:string;kind:'location'|'track';color?:string;start?:string;end?:string}):Promise<VehicleApiResult>{
  const response=await fetch('/api/company-vehicle',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
  if(!response.headers.get('content-type')?.includes('application/json'))throw Error('车辆查询服务未部署');
  const result=await response.json();if(!response.ok)throw Error(result.error||'车辆查询失败');return result;
}
