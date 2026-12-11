import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const base=process.env.APP_URL||'http://127.0.0.1:4631';
  await page.goto(base+'/index/agent');await page.getByPlaceholder('发消息...').waitFor();
  const ids=await page.evaluate(async()=>{
    const {useVehicleQueryArchive}=await import('/src/pinia/vehicleQueryArchive.ts');
    const {agentWorkData}=await import('/src/pinia/agentWork.ts');
    const a=useVehicleQueryArchive(),w=agentWorkData();
    const ids=['车辆轨迹查询','历史质量分析','车辆定位查询'].map(type=>a.add({type,projectId:w.currentProjectId,status:'completed',source:'布局检查',completedAt:Date.now(),targets:[{vehicle:{id:crypto.randomUUID(),taskId:'',projectId:w.currentProjectId,plate:'皖AN7060',start:'2026-12-10 10:00:00',end:'2026-12-10 18:00:00',points:[],error:'未返回轨迹点',source:'布局检查',row:2}}]}).id);
    w.openExternalH5('/vehicle-query?taskId='+ids[0],'车辆轨迹查询');return ids;
  });
  const frame=page.frameLocator('iframe[src^="/vehicle-query"]');
  await frame.getByLabel('车辆轨迹详情',{exact:true}).waitFor();
  assert.equal(await frame.getByRole('button',{name:'返回列表',exact:true}).count(),0);
  assert.equal(await frame.getByRole('button',{name:'新窗口打开',exact:true}).count(),0);
  assert.equal(await frame.getByRole('switch').count(),0);
  const link=page.getByRole('link',{name:'新窗口打开',exact:true});await link.waitFor();
  const opened=page.waitForEvent('popup');await link.click();const popup=await opened;
  await popup.getByLabel('车辆轨迹详情',{exact:true}).waitFor();
  assert(popup.url().includes(ids[0]));
  assert.equal(await popup.getByRole('button',{name:'返回列表',exact:true}).count(),0);
  assert.equal(await popup.getByRole('switch').count(),0);
  assert.equal(await popup.getByRole('button',{name:'新窗口打开',exact:true}).count(),0);
  await popup.close();
  for(const id of ids){
    await page.goto(base+'/vehicle-query?taskId='+id);
    await page.locator('.query-detail').waitFor();
    assert.equal(await page.getByRole('button',{name:'返回列表',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'新窗口打开',exact:true}).count(),0);
    assert.equal(await page.getByRole('switch').count(),0);
  }
  for(const id of ids){
    await page.goto(base+'/index/query-detail?taskId='+id);
    await page.getByRole('button',{name:'返回列表',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'新窗口打开',exact:true}).count(),1);
    assert.equal(await page.getByRole('switch').count(),0);
    assert.equal(await page.getByText('水印',{exact:true}).count(),0);
    assert.equal(await page.locator('.task-header,.task-information').count(),0);
    if(id!==ids[2])assert.equal(await page.getByRole('tab',{name:'位置明细',exact:true}).count(),1);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS conversation header new-window link and popup, hidden iframe controls, standalone controls absent for all types, project location actions retained without watermark switch.');
}finally{await browser.close();}
