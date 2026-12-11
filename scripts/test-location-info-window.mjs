import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
  const page=await browser.newPage({viewport:{width:1200,height:800}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const base=process.env.APP_URL||'http://127.0.0.1:4631';
  await page.goto(base+'/index/agent');await page.getByPlaceholder('发消息...').waitFor();
  const id=await page.evaluate(async()=>{
    const {useVehicleQueryArchive}=await import('/src/pinia/vehicleQueryArchive.ts');
    const {agentWorkData}=await import('/src/pinia/agentWork.ts');
    const w=agentWorkData();return useVehicleQueryArchive().add({type:'车辆定位查询',projectId:w.currentProjectId,source:'信息窗验证',completedAt:Date.now(),targets:['豫EB5789','苏NDJ623'].map((plate,i)=>({vehicle:{id:'info-'+i,taskId:'',projectId:w.currentProjectId,plate,start:'2026-12-11 13:56:35',end:'2026-12-11 13:56:35',error:'',source:'信息窗验证',row:i+2,points:[{at:'2026-12-11 13:56:35',lng:113.02+i*.02,lat:25.8+i*.02,km:null,speed:0,direction:0,location:'湖南省郴州市桂阳县红叶，西北方向，300.0米',stop:0,offline:0}]}}))}).id;
  });
  await page.goto(base+'/vehicle-query?taskId='+id);
  await page.locator('[data-map-ready="true"]').waitFor({timeout:60000});
  await page.locator('.amap-marker').filter({hasText:'豫EB5789'}).click();
  const dialog=page.getByRole('dialog',{name:'车辆定位详情',exact:true});await dialog.waitFor();
  assert((await dialog.innerText()).includes('2026-12-11 13:56:35'));
  assert((await dialog.innerText()).includes('湖南省郴州市桂阳县红叶'));
  assert.equal(await page.locator('.location-info').count(),0);
  await page.locator('.amap-info-close').click();await dialog.waitFor({state:'hidden'});
  await page.locator('.amap-marker').filter({hasText:'苏NDJ623'}).click();await dialog.waitFor();
  assert.equal(await dialog.locator('h3').innerText(),'苏NDJ623');
  await page.setViewportSize({width:390,height:844});
  await page.waitForTimeout(600);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const box=await dialog.boundingBox();assert(box.width<=390);
  assert.deepEqual(errors,[]);
  console.log('PASS anchored vehicle info window: plate, time, address, close/reopen, two-vehicle switching, mobile, no page errors.');
}finally{await browser.close();}
