import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {createHmac} from 'node:crypto';
import https from 'node:https';

export async function callApi(path,business,credentialPath=process.env.COMPANY_OPENAPI_CREDENTIALS||join(homedir(),'.codex','company-openapi.credentials.json')){
  const credentials=JSON.parse(await readFile(credentialPath,'utf8'));
  if(!credentials.token||!credentials.client_id||!credentials.srt)throw Error('车辆服务凭据配置不完整');
  const params={cid:String(credentials.client_id),token:String(credentials.token),...business};
  const sign=createHmac('sha1',credentials.srt).update(Object.entries(params).map(([k,v])=>k+v).sort().join('')).digest('hex').toUpperCase();
  const body=new URLSearchParams({...params,sign}).toString();
  const data=await new Promise((resolve,reject)=>{
    const req=https.request({hostname:'zhiyunopenapi.95155.com',path:'/save/apis/'+path,method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Content-Length':Buffer.byteLength(body)}},res=>{
      let text='';res.on('data',chunk=>{text+=chunk;if(text.length>12000000)req.destroy(Error('响应超过读取限制'));});
      res.on('end',()=>{try{if(res.statusCode!==200)throw Error();resolve(JSON.parse(text));}catch{reject(Error('车辆接口HTTP或响应格式错误'));}});res.on('error',()=>reject(Error('车辆接口响应中断')));
    });req.setTimeout(30000,()=>req.destroy());req.on('error',()=>reject(Error('车辆接口连接失败或超时，未自动重试')));req.end(body);
  });
  if(String(data.status)!=='1001')throw Error(({1006:'查询无数据',1011:'出口IP不在白名单',1014:'接口权限不足',1016:'凭据已失效，请更新服务端配置',1017:'账号余额不足',1031:'接口签名校验失败'})[String(data.status)]||'车辆接口业务查询失败');
  return data.result;
}
const date=value=>Date.parse(value.includes('T')?value:value.replaceAll('/','-').replace(' ','T')+'+08:00');
const format=value=>new Date(value+8*3600000).toISOString().slice(0,19).replace('T',' ');
function point(raw,at){const lng=Number(raw.lon)/600000,lat=Number(raw.lat)/600000;if(!raw.lon||!raw.lat||!Number.isFinite(lng)||!Number.isFinite(lat)||Math.abs(lng)>180||Math.abs(lat)>90||!Number.isFinite(at))return null;return {at:format(at),lng,lat,km:null,location:raw.adr||'地址未返回',stop:0,offline:0,speed:raw.spd==null?null:Number(raw.spd),direction:raw.drc==null?null:Number(raw.drc)};}
export async function queryVehicle(input,query=callApi){
  if(!/^[\u4e00-\u9fff][A-Z][A-Z0-9]{5,6}$/.test(input?.plate||''))throw Error('请提供完整车牌号');
  if(!['location','track'].includes(input.kind))throw Error('不支持的查询类型');
  const points=[],errors=[];let mileage=null;
  if(input.kind==='location'){
    const raw=await query('vLastLocationV3',{vclN:input.plate,timeNearby:'24'});const p=point(raw,Number(raw?.utc));if(p)points.push(p);
  }else{
    const start=date(input.start||''),end=date(input.end||'');
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end>Date.now()||end-start>31*86400000)throw Error('轨迹起止时间须有效且不超过31天');
    const color=({'黄色':'2','蓝色':'1','黄绿色':'3'})[input.color];if(!color)throw Error('请提供车牌颜色（黄色、蓝色、黄绿色）');
    let sum=0,hasMileage=true;
    for(let cursor=start;cursor<end;cursor+=72*3600000){
      try{
        const raw=await query('routerPath',{vclN:input.plate,vco:color,qryBtm:format(cursor),qryEtm:format(Math.min(end,cursor+72*3600000)),parkMins:'10'});
        if(raw.mileage==null||!Number.isFinite(Number(raw.mileage)))hasMileage=false;else sum+=Number(raw.mileage);
        for(const item of raw.trackArray||[]){const m=/^(\d{4})(\d{2})(\d{2})\/(\d{2})(\d{2})(\d{2})$/.exec(String(item.gtm));if(!m)continue;const at=date(`${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}`);const p=point(item,at);if(p&&at>=start&&at<=end)points.push(p);}
      }catch(e){errors.push(`${format(cursor)}：${e.message}`);break;}
    }if(hasMileage&&!errors.length)mileage=sum;
  }
  const ordered=[...new Map(points.map(p=>[`${p.at}|${p.lng}|${p.lat}`,p])).values()].sort((a,b)=>date(a.at)-date(b.at));
  return {plate:input.plate,kind:input.kind,coordinateSystem:'WGS84',queriedAt:new Date().toISOString(),points:ordered,mileage,error:errors.join('；')||(!ordered.length?'未返回有效定位或轨迹数据':''),partial:!!errors.length&&!!ordered.length};
}
export function companyVehiclePlugin(env){
  return {name:'company-vehicle-api',configureServer(server){server.middlewares.use('/api/company-vehicle',async(req,res)=>{
    res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');
    if(req.method!=='POST'){res.statusCode=405;res.end('{}');return;}
    try{if(!req.headers.origin||new URL(req.headers.origin).host!==req.headers.host)throw Error('不允许跨站查询');let body='';for await(const chunk of req){body+=chunk;if(body.length>4096)throw Error('请求过大');}const result=await queryVehicle(JSON.parse(body),(path,params)=>callApi(path,params,env.COMPANY_OPENAPI_CREDENTIALS));res.end(JSON.stringify(result));}
    catch{res.statusCode=502;res.end(JSON.stringify({error:'车辆查询失败，请检查查询条件、服务端凭据及接口权限；未自动重试'}));}
  });}};
}
