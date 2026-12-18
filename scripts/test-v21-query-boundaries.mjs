import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const appUrl = process.env.APP_URL || 'http://127.0.0.1:4631';
const artifacts = process.env.TEST_OUTPUT_DIR || 'outputs/tests';
await mkdir(artifacts, { recursive: true });
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],calls=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/company-vehicle',async route=>{const q=route.request().postDataJSON();calls.push(q);await route.fulfill({contentType:'application/json',body:JSON.stringify({plate:q.plate,kind:q.kind,error:'',points:[{at:'2025-12-02 10:00:00',lng:114.5,lat:37.1,km:0,location:'测试返回位置',stop:0,offline:0,speed:0,direction:0}],queriedAt:new Date().toISOString(),mileage:null,partial:false})});});
 await page.goto(appUrl+'/index/agent');await page.getByPlaceholder('发消息...').waitFor();
 const meta=await page.evaluate(async()=>{
  const {agentWorkData}=await import('/src/pinia/agentWork.ts');const {useAgentDailyTasks}=await import('/src/pinia/agentDailyTasks.ts');const {useHistoryQuality}=await import('/src/pinia/historyQuality.ts');const {useVehicleQueryArchive}=await import('/src/pinia/vehicleQueryArchive.ts');const work=agentWorkData(),store=useAgentDailyTasks(),history=useHistoryQuality(),archive=useVehicleQueryArchive(),a=work.currentProjectId,b='P001',now=Date.now();
  store.tasks=[];history.tasks=[];archive.records=[];
  const task=(id,projectId)=>({id,name:id,prompt:'整理业务数据',projectId,trigger:'once',origin:'manual',createdAt:now,attachments:[],runs:[{id:id+'-run',source:'manual',status:'running',prompt:'整理业务数据',startedAt:now,nextStepAt:now+3600000,activeStep:0,steps:[{title:'读取数据',text:'处理中'}],result:'',progress:{total:1,processed:0,success:0,failed:0}}]});store.tasks=[task('提醒一',a),task('提醒二',a),task('其他项目',b)];store.persistTasks();
  const first=archive.numberFor('first-A',a),second=archive.numberFor('second-A',a),other=archive.numberFor('first-B',b);return {a,b,first,second,other};
 });assert.equal(Number(meta.second.slice(2)),Number(meta.first.slice(2))+1);assert(/^RW\d{6}$/.test(meta.other));
 await page.evaluate(async()=>{const {useAgentDailyTasks}=await import('/src/pinia/agentDailyTasks.ts');for(const t of useAgentDailyTasks().tasks.slice(0,2))Object.assign(t.runs[0],{status:'complete',finishedAt:Date.now(),result:'处理完成'});});
 await page.getByRole('status',{name:'2个任务完成未读',exact:true}).waitFor();await page.getByRole('button',{name:'做任务',exact:true}).click();await page.getByRole('button',{name:'查看任务 提醒一',exact:true}).click();await page.getByRole('status',{name:'1个任务完成未读',exact:true}).waitFor();await page.getByRole('button',{name:'查看任务 提醒二',exact:true}).click();assert.equal(await page.getByRole('status',{name:'1个任务完成未读',exact:true}).count(),0);
 await page.getByRole('button',{name:'新对话',exact:true}).click();
 const result=await page.evaluate(async meta=>{
  const {useVehicleQueryArchive}=await import('/src/pinia/vehicleQueryArchive.ts');const {queryDateRange}=await import('/src/views/AgentWork/queryRetention.ts');const archive=useVehicleQueryArchive(),now=Date.now(),day=86400000;
  const add=(id,type,age,projectId)=>({id,type,projectId,created:now-age*day,completedAt:now-age*day,status:'completed',source:'测试',targets:[]});archive.records=[add('expired-location','车辆定位查询',8,meta.a),add('recent-location','车辆定位查询',1,meta.a),add('month-history','历史质量分析',20,meta.a),add('expired-history','历史质量分析',40,meta.a),add('other-project','车辆轨迹查询',1,meta.b)];archive.prune(now);return {ids:archive.records.map(r=>r.id),range:queryDateRange()};
 },meta);assert.deepEqual(result.ids,['recent-location','month-history','other-project']);
 await page.getByRole('button',{name:'历史车辆位置轨迹',exact:true}).click();
 const total=page.locator('.list-pagination > span');
 await total.waitFor();
 assert.equal(await total.innerText(),'共 1 条');
 const start=page.getByLabel('开始时间筛选');
 await start.fill(await start.getAttribute('min'));
 assert.equal(await total.innerText(),'共 2 条');
 await page.locator('.project-switcher .el-select__wrapper').click();
 await page.getByRole('combobox',{name:'切换项目'}).fill('华东干线在途监控');
 await page.getByRole('option',{name:'华东干线在途监控',exact:true}).click();
 await page.getByRole('button',{name:'历史车辆位置轨迹',exact:true}).click();
 assert.equal(await total.innerText(),'共 1 条');
 await page.goto(appUrl+'/index/agent');await page.getByPlaceholder('发消息...').waitFor();
 const taskId=await page.evaluate(async()=>{const {useAgentDailyTasks}=await import('/src/pinia/agentDailyTasks.ts');const {agentWorkData}=await import('/src/pinia/agentWork.ts');const s=useAgentDailyTasks();s.tasks=[];return s.saveTask(agentWorkData().currentProjectId,{name:'历史业务质量分析接口任务',prompt:'查询苏NDJ623黄色车辆2025年12月2日10:00到18:00轨迹',trigger:'once',attachments:[]});});
 for(let i=0;i<100;i++){const status=await page.evaluate(async id=>{const {useAgentDailyTasks}=await import('/src/pinia/agentDailyTasks.ts');return useAgentDailyTasks().tasks.find(t=>t.id===id)?.runs[0]?.status;},taskId);if(['complete','partial','failed'].includes(status))break;await page.waitForTimeout(100);}
 const task=await page.evaluate(async id=>{const {useAgentDailyTasks}=await import('/src/pinia/agentDailyTasks.ts');const {useVehicleQueryArchive}=await import('/src/pinia/vehicleQueryArchive.ts');const s=useAgentDailyTasks();return {task:s.tasks.find(t=>t.id===id),record:useVehicleQueryArchive().records.find(t=>t.id===id),download:s.resultDownloads.some(d=>d.taskId===id)};},taskId);if(calls.length!==1)console.log('TASK_DIAGNOSTIC',JSON.stringify(task));assert.equal(calls.length,1);assert.equal(task.record.type,'历史质量分析');assert.equal(task.task.runs[0].trajectoryVehicles[0].points[0].location,'测试返回位置');assert.equal(task.download,false);
 await page.goto(appUrl+'/index/query-detail?taskId='+taskId);await page.locator('[data-map-ready="true"]').waitFor({timeout:90000});await page.setViewportSize({width:390,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:artifacts+'/v21-mobile-history.png'});
 const popupPromise=page.waitForEvent('popup');await page.getByRole('button',{name:'新窗口打开',exact:true}).click();const popup=await popupPromise;await popup.waitForURL('**/vehicle-query?**');assert.equal(new URL(popup.url()).searchParams.get('taskId'),taskId);await popup.close();
 assert.deepEqual(errors,[]);console.log('PASS project numbering and isolation, filtered totals, one month/7-day pruning, unread +2/read -1/hide zero, manual long task calls API once and archives actual returned points, no trajectory downloads, mobile and new window.');
}finally{await browser.close();}
