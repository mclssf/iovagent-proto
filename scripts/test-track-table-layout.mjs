import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({channel:'msedge',headless:true});
const folder='outputs/track-layout-'+new Date(Date.now()+8*3600000).toISOString().replace(/[-:]/g,'').replace('T','_').slice(0,15);
await mkdir(folder,{recursive:true});
try{
  const page=await browser.newPage({viewport:{width:1558,height:915}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const base=process.env.APP_URL||'http://127.0.0.1:4631';
  await page.goto(base+'/index/agent');await page.getByPlaceholder('发消息...').waitFor();
  const ids=await page.evaluate(async()=>{
    const {useVehicleQueryArchive}=await import('/src/pinia/vehicleQueryArchive.ts');
    const {agentWorkData}=await import('/src/pinia/agentWork.ts');
    const a=useVehicleQueryArchive(),w=agentWorkData();
    return ['车辆轨迹查询','历史质量分析'].map(type=>a.add({type,projectId:w.currentProjectId,source:'布局测试',completedAt:Date.now(),status:'completed',targets:[{vehicle:{id:crypto.randomUUID(),taskId:'',projectId:w.currentProjectId,plate:'皖AN7060',start:'2026-12-10 10:00:00',end:'2026-12-10 11:00:00',source:'布局测试',row:2,error:'',points:Array.from({length:32},(_,i)=>({at:'2026-12-10 10:'+String(i).padStart(2,'0')+':00',lng:114.4+i*.01,lat:30.6+i*.01,km:i*2,location:'测试位置 '+i,stop:i===4?7:i===20?108:0,offline:0,stopStartTime:i===4?'2026-12-10 10:04:00':undefined,stopEndTime:i===4?'2026-12-10 10:11:00':undefined}))}}]}).id);
  });
  for(const id of ids){
    await page.goto(base+'/vehicle-query?taskId='+id);
    await page.getByRole('tab',{name:'位置明细',exact:true}).waitFor();
    await page.locator('[data-map-ready="true"]').waitFor({timeout:60000});
    assert.equal(await page.locator('.track-information').count(),0);
    assert.equal(await page.locator('tbody tr').count(),15);
    const map=await page.locator('.history-map-stage').boundingBox(),table=await page.locator('.history-track-table').boundingBox();
    assert(map.width>1500&&table.y>map.y+map.height);
    await page.getByRole('button',{name:'播放',exact:true}).click();await page.waitForFunction(()=>Number(document.querySelector('[aria-label="轨迹回放进度"]')?.value)>0,null,{timeout:5000});
    await page.getByRole('button',{name:'暂停',exact:true}).click();
    await page.locator('.el-pager').getByText('2',{exact:true}).click();assert((await page.locator('tbody tr').first().innerText()).startsWith('16'));
    await page.getByRole('tab',{name:'停车明细（2次）',exact:true}).click();
    assert.equal(await page.locator('tbody tr').count(),2);
    assert.deepEqual(await page.locator('thead th').allTextContents(),['序号','停车位置描述','停车开始时间','停车结束时间','停车时长']);
    assert((await page.locator('tbody').innerText()).includes('1小时48分钟'));
    await page.screenshot({path:folder+'/'+id+'_stops.png'});
    await page.getByRole('button',{name:'收起明细',exact:true}).click();assert.equal(await page.locator('.history-track-table').isVisible(),false);
    assert((await page.locator('.history-map-stage').boundingBox()).height>map.height);
    await page.getByRole('button',{name:'展开明细',exact:true}).click();
    await page.getByRole('tab',{name:'位置明细',exact:true}).click();
    await page.waitForTimeout(1500);
    await page.screenshot({path:folder+'/'+id+'_positions.png'});
    await page.setViewportSize({width:390,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.setViewportSize({width:1558,height:915});
  }
  assert.deepEqual(errors,[]);console.log('PASS both trajectory types: full-width map, playback, position/stopping columns, pagination, collapse/expand, mobile, no page errors.');console.log(folder);
}finally{await browser.close();}
