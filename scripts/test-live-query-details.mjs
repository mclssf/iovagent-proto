import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const stamp = new Date(Date.now()+8*3600000).toISOString().replace(/[-:]/g,'').replace('T','_').slice(0,15);
const folder = 'outputs/live-query-'+stamp;
await mkdir(folder,{recursive:true});
try {
  const page = await browser.newPage({viewport:{width:1558,height:915}}), errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const base=process.env.APP_URL||'http://127.0.0.1:4631';
  await page.goto(base+'/index/agent');
  await page.getByPlaceholder('发消息...').waitFor();
  const result=await page.evaluate(async()=>{
    const {useVehicleQueryArchive}=await import('/src/pinia/vehicleQueryArchive.ts');
    const {agentWorkData}=await import('/src/pinia/agentWork.ts');
    const archive=useVehicleQueryArchive(),work=agentWorkData();
    const records=[],reports=[];
    for(const request of [{kind:'location',plate:'苏NDJ623'},{kind:'location',plate:'皖KR3580'},{kind:'track',plate:'皖AN7060',color:'黄色',start:'2026-12-10 10:00:00',end:'2026-12-10 18:00:00'}]){
      const response=await fetch('/api/company-vehicle',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request)});
      const data=await response.json();
      reports.push({plate:request.plate,kind:request.kind,httpStatus:response.status,points:data.points?.length||0,error:data.error||''});
      records.push({request,data});
    }
    const vehicle=({request,data})=>({id:crypto.randomUUID(),taskId:'',projectId:work.currentProjectId,plate:request.plate,start:request.start||data.points?.[0]?.at||'',end:request.end||data.points?.[0]?.at||'',source:'公司OpenAPI',row:0,points:data.points||[],error:data.error||'',mileage:data.mileage,queriedAt:data.queriedAt});
    const common={projectId:work.currentProjectId,status:'completed',completedAt:Date.now(),source:work.currentProject.name};
    const locations=archive.add({...common,type:'车辆定位查询',targets:records.slice(0,2).map(r=>({vehicle:vehicle(r)}))});
    const track=archive.add({...common,type:'车辆轨迹查询',targets:[{vehicle:vehicle(records[2])}]});
    const historical=archive.add({...common,type:'历史质量分析',taskName:'历史业务质量分析接口验证',targets:[{vehicle:vehicle(records[2])}]});
    return {reports,locationId:locations.id,trackId:track.id,historyId:historical.id};
  });
  console.log(JSON.stringify(result.reports));
  const checks=[];
  for(const [kind,id] of [['location',result.locationId],['track',result.trackId],['history',result.historyId]]){
    await page.goto(base+'/vehicle-query?taskId='+id);
    await page.locator(kind==='location'?'.location-canvas':'.history-track-tabs').waitFor();
    assert.equal(await page.getByRole('button',{name:'返回列表',exact:true}).count(),0);
    if(kind==='location'){
      assert.equal(await page.locator('.location-results').count(),0);
      await page.locator('.location-canvas[data-map-ready="true"]').waitFor({timeout:60000});
    }else{
      await page.locator('.history-track-table').waitFor();
      await page.locator('[data-map-ready="true"]').waitFor({timeout:60000});
      assert.equal(await page.getByText('运输事件',{exact:true}).count(),0);
      await page.getByRole('button',{name:'播放',exact:true}).click();
      await page.waitForTimeout(800);
      assert(Number(await page.getByRole('slider').inputValue())>0);
    }
    await page.waitForTimeout(1800);
    if(kind==='location')assert.equal(await page.locator('.amap-marker').count(),2);
    await page.screenshot({path:folder+'/'+kind+'_'+stamp+'.png'});
    await page.setViewportSize({width:390,height:844});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.waitForTimeout(1000);
    await page.screenshot({path:folder+'/'+kind+'_mobile_'+stamp+'.png'});
    await page.setViewportSize({width:1558,height:915});
    checks.push(kind+' layout, map and mobile passed');
  }
  assert.deepEqual(errors,[]);
  await writeFile(folder+'/result_'+stamp+'.json',JSON.stringify({reports:result.reports,checks,pageErrors:errors},null,2));
  console.log('PASS '+checks.join('; '));
  console.log(folder);
} finally {await browser.close();}
