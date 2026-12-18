import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
  const page=await browser.newPage(),errors=[];let queries=0;
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(r.url().includes('/api/company-vehicle'))queries++;});
  const base=process.env.APP_URL||'http://127.0.0.1:4631';
  await page.goto(base+'/index/agent');await page.getByPlaceholder('发消息...').waitFor();
  const result=await page.evaluate(async()=>{
    const {queryVehicleDays}=await import('/src/views/AgentWork/queryRetention.ts');
    const {useHistoryQuality}=await import('/src/pinia/historyQuality.ts');
    const h=useHistoryQuality(),task=h.tasks.find(t=>t.id==='history-success-example-20261211');
    return {days:[queryVehicleDays('2026-12-10 23:59:59','2026-12-11 00:00:00'),queryVehicleDays('2026-12-10 01:00:00','2026-12-10 23:00:00'),queryVehicleDays('2026-12-10 23:00:00','2026-12-12 01:00:00'),queryVehicleDays('2026-12-11 00:00:00'),queryVehicleDays('invalid','invalid')],task,points:h.vehicles.find(v=>v.taskId===task?.id)?.points.length};
  });
  assert.deepEqual(result.days,[2,1,3,1,0]);assert.equal(result.points,25);assert.equal(result.task.runs[0].status,'completed');
  await page.goto(base+'/index/daily-tasks?taskId='+result.task.id);
  await page.getByRole('button',{name:'查看任务 '+result.task.name,exact:true}).click();
  await page.getByText('查询已结束。成功 1 辆，未获取轨迹 0 辆。',{exact:false}).waitFor();
  assert(await page.getByText('整理车辆轨迹',{exact:true}).isVisible());
  await page.getByRole('button',{name:'查看历史车辆位置轨迹',exact:true}).click();
  await page.getByRole('heading',{name:'历史车辆位置轨迹',exact:true}).waitFor();
  assert.equal(await page.locator('tbody tr').count(),1);
  assert.equal(await page.locator('.summary-item strong').last().innerText(),'2');
  await page.getByRole('button',{name:'查看详情',exact:true}).click();
  await page.locator('[data-map-ready="true"]').waitFor({timeout:60000});
  await page.getByRole('button',{name:'播放',exact:true}).click();await page.waitForTimeout(750);assert(Number(await page.getByRole('slider').inputValue())>0);
  await page.reload();await page.getByRole('button',{name:'播放',exact:true}).waitFor();
  const count=await page.evaluate(async()=>{const {useHistoryQuality}=await import('/src/pinia/historyQuality.ts');return useHistoryQuality().tasks.filter(t=>t.id==='history-success-example-20261211').length;});
  assert.equal(count,1);assert.equal(queries,0);assert.deepEqual(errors,[]);
  console.log('PASS calendar-day boundaries, seeded success execution process, filtered task link, 25-point map playback, reload without duplicates or API calls.');
}finally{await browser.close();}
