import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
  const page=await browser.newPage();let calls=0;
  page.on('request',r=>{if(r.url().includes('/api/company-vehicle'))calls++;});
  const base=process.env.APP_URL||'http://127.0.0.1:4631';
  await page.goto(base+'/index/agent',{waitUntil:'domcontentloaded'});await page.getByPlaceholder('发消息...').waitFor();
  const state=await page.evaluate(async()=>{
    const {historyQueryDateError}=await import('/src/views/AgentWork/historyQueryWindow.ts');
    const {parseHistoryRows,useHistoryQuality}=await import('/src/pinia/historyQuality.ts');
    const {useVehicleQueryArchive}=await import('/src/pinia/vehicleQueryArchive.ts');
    const now=Date.parse('2026-12-11T14:00:00+08:00');
    const checks=[historyQueryDateError('2025-12-10 23:00:00','2025-12-11 02:00:00',now),historyQueryDateError('2023-12-11 14:00:00','2026-06-11 14:00:00',now),historyQueryDateError('2023-12-11 13:59:59','2024-01-01 00:00:00',now),historyQueryDateError('2026-06-11 13:00:00','2026-06-11 14:00:01',now)];
    const row={'车牌号':'晋C00557D','开始时间':'2026-12-10 10:00:00','结束时间':'2026-12-10 18:00:00'};
    const historical=parseHistoryRows([row],'历史分析.xlsx'),normal=parseHistoryRows([row],'普通轨迹.xlsx',false);
    const h=useHistoryQuality(),task=h.tasks.find(t=>t.example),v=h.vehicles.find(v=>v.taskId===task.id);
    return {checks,historical:historical.issues.length,normal:normal.records.length,start:v.start,end:v.end,pointStart:v.points[0].at,pointEnd:v.points.at(-1).at,number:useVehicleQueryArchive().numberFor(task.id,task.projectId)};
  });
  assert.equal(state.checks[0],'');assert.equal(state.checks[1],'');assert(state.checks[2].includes('3年前'));assert(state.checks[3].includes('半年前'));
  assert.equal(state.historical,1);assert.equal(state.normal,1);
  assert.equal(state.start,'2025-12-10 23:00:00');assert.equal(state.end,'2025-12-11 02:00:00');assert.equal(state.pointStart,state.start);assert.equal(state.pointEnd,state.end);
  await page.goto(base+'/index/history-vehicles',{waitUntil:'domcontentloaded'});await page.getByPlaceholder('搜索任务编号或车牌号').fill(state.number);
  await page.getByRole('button',{name:'查看详情',exact:true}).click();
  await page.locator('.map-caption').waitFor();assert((await page.locator('.map-caption').innerText()).includes('2025-12-10 23:00:00'));
  assert.equal(calls,0);console.log('PASS three-year/six-month inclusive boundaries, history-only validation, December 2025 success example and point timestamps, preserved RW link, no API requests.');
}finally{await browser.close();}
