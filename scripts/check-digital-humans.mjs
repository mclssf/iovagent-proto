import assert from 'node:assert/strict';
import { createServer } from 'node:http';
const { chromium }=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base=process.env.APP_URL || 'http://127.0.0.1:5811';
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'chrome'});
const context=await browser.newContext({viewport:{width:1440,height:900}});
const page=await context.newPage(),ops=await context.newPage(),installed=await context.newPage();
const errors=[];context.on('weberror',e=>errors.push(e.error().message));
context.on('console',m=>{if(m.type()==='error' && !(m.location().url.endsWith('/api/digital-human/embed-session')&&m.text().includes('410')))errors.push(m.text());});
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
async function switchWorkspace(p, name) {
  await p.locator('.project-switcher .el-select__wrapper').click();
  await p.getByRole('combobox',{name:'切换项目',exact:true}).fill(name);
  await p.locator('.project-switcher-popper').getByRole('option',{name,exact:true}).click();
}
const workspaceId=()=>page.evaluate(async()=>{
  const {agentWorkData}=await import('/src/pinia/agentWork.ts');
  return agentWorkData().currentProjectId;
});
const question=async text=>{await page.getByLabel('页面调整要求').fill(text);await btn(page,'发送调整要求').click();};
const signIn=(p,name)=>p.addInitScript(user=>{if(window===window.top)localStorage.setItem('iovagent_login_user',user);},name);
async function copyId(scope,p=page){
  await p.bringToFront();
  const id=await btn(scope,'复制页面 ID').getAttribute('title');
  const visible=scope.locator('.dh-page-id code');
  const expected=await visible.count()?await visible.innerText():id;
  assert(expected);
  await btn(scope,'复制页面 ID').click();
  await p.waitForFunction(async id=>await navigator.clipboard.readText()===id,expected);
  assert.equal(await p.getByRole('dialog').count(),0);return expected;
}
async function saveDraft(){
  await page.bringToFront();
  assert(await btn(page,'提交审核').isDisabled());
  await btn(page,'保存修改').click();await page.getByRole('status').filter({hasText:'修改已保存'}).first().waitFor();
}
async function submit(){await btn(page,'提交审核').click();const d=page.getByRole('dialog',{name:'提交审核'});assert.equal(await d.getByLabel('指定验收人').count(),0);await btn(d,'确认提交').click();}
let pageAddress;
const releaseUrl=v=>'https://release.example.test/boards/'+v;
const live=(scope,v='1.0')=>scope.frameLocator('iframe.dh-deployed-page').getByRole('heading',{name:'履约分析 '+v,exact:true});
async function approve(){await btn(ops,'处理版本').click();await btn(ops,'审核通过').click();}
async function publish(v){
  const url=ops.getByLabel('部署 URL',{exact:true});
  assert(await btn(ops,'发布').isDisabled());
  assert.equal(await ops.getByLabel('部署记录').count(),0);
  await url.fill('not-a-url');await btn(ops,'发布').click();await ops.getByRole('alert').filter({hasText:'请输入完整'}).waitFor();
  await url.fill(releaseUrl(v));await btn(ops,'发布').click();await btn(ops,'取消').click();
  await btn(ops,'发布').click();await btn(ops,'确认发布').click();
}
let host;
try{
  await context.route('https://release.example.test/boards/*',r=>r.fulfill({contentType:'text/html;charset=utf-8',body:'<!doctype html><h1>履约分析 '+new URL(r.request().url()).pathname.split('/').pop()+'</h1>'}));
  await signIn(page,'林晨');
  await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:base});
  await page.goto(base+'/index/my-humans');
  await switchWorkspace(page,'华东干线在途监控');
  await btn(page,'我的数字人').click();
  const chat=page.getByRole('region',{name:'项目聊天',exact:true});
  const pages=page.getByRole('region',{name:/^我的数字人功能/});
  await chat.getByText('项目对话数字人',{exact:true}).waitFor();
  assert.deepEqual(await chat.getByRole('button').allInnerTexts(),['复制页面 ID','预览']);
  assert.equal(await chat.locator('code').count(),0);
  assert.equal(await pages.getByText('项目对话数字人',{exact:true}).count(),0);
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:844});
    await page.waitForFunction(w=>innerWidth===w && !!document.querySelector('.compact-workspace')===(w<=700),width);
    const top=await chat.boundingBox(),bottom=await pages.boundingBox();
    assert(top.y+top.height<=bottom.y+1 && top.x===bottom.x && top.width===bottom.width);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.setViewportSize({width:1440,height:900});
  await btn(page,'接入说明').click();
  const example=await page.getByLabel('JS API 接入示例').inputValue();
  assert.match(example,/DakaEmbed\.mount/);assert(!/iframe|App Secret|sk_/.test(example));
  await page.bringToFront();await btn(page,'复制示例').click();
  await page.waitForFunction(async s=>await navigator.clipboard.readText()===s,example);
  const sample=(app,id)=>example.replace('YOUR_APP_ID',app).replace('YOUR_PAGE_ID',id);
  await btn(page,'返回我的数字人').click();await btn(page,'嵌入数字人').click();
  await btn(page,'添加接入系统').click();
  const create=page.getByRole('dialog',{name:'添加接入系统'});await btn(create,'复制密钥').waitFor();
  assert.equal(await create.getByLabel('接入环境').count(),0);
  assert(await btn(create,'创建').isDisabled());assert.equal(await create.getByRole('checkbox').count(),0);
  const discarded=await create.getByLabel('App ID').inputValue();
  await btn(create,'取消').click();
  assert.equal(await page.evaluate(id=>localStorage.getItem('iovagent:embed-system:v1:'+id),discarded),null);
  await btn(page,'添加接入系统').click();await btn(create,'复制密钥').waitFor();
  await create.getByLabel('系统名称').fill('运输 TMS');
  const credentials=page.getByRole('dialog',{name:'接入凭证'});
  const firstKey=await create.getByLabel('App Secret').inputValue();
  const appId=await create.getByLabel('App ID').inputValue();
  assert.notEqual(appId,discarded);
  assert(await create.getByLabel('App ID').evaluate(el=>el.readOnly));assert(await create.getByLabel('App Secret').evaluate(el=>el.readOnly));
  await btn(create,'创建').click();await create.waitFor({state:'detached'});assert.equal(await credentials.count(),0);
  assert(!(await page.evaluate(k=>JSON.stringify(localStorage).includes(k),firstKey)));
  // A saved system from the earlier version must keep its ID and secret without the old selection.
  await page.evaluate(id=>{
    const key='iovagent:embed-system:v1:'+id,r=JSON.parse(localStorage.getItem(key));
    assertNoStoredSecret(r);if('environment' in r)throw Error('Unexpected environment');
    r.lastUsed=new Date().toISOString();r.grants=[];r.grantRevisions={};r.projects=['retired-project'];localStorage.setItem(key,JSON.stringify(r));
    function assertNoStoredSecret(record){if('secret' in record || 'grants' in record)throw Error('Unexpected credential or grants field');}
  },appId);
  await page.reload();
  const systemRow=page.getByRole('row').filter({hasText:'运输 TMS'});
  await systemRow.getByText('已启用',{exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});await systemRow.waitFor();
  await page.waitForFunction(()=>innerWidth===390 && !!document.querySelector('.compact-workspace'));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.setViewportSize({width:1440,height:900});
  assert.equal(await btn(systemRow,'接入检查').count(),0);
  assert.deepEqual(await page.getByRole('columnheader').allTextContents(),['接入系统 / App ID','状态','操作']);
  await btn(systemRow,'配置').click();await btn(page,'更换密钥').click();await btn(page,'确认更换').click();
  const secret=await credentials.getByLabel('App Secret').inputValue();assert.notEqual(secret,firstKey);
  await btn(credentials,'完成').click();
  const management=await context.newPage();await management.goto(base+'/index/my-humans/embeds');
  await btn(management,'添加接入系统').waitFor();
  async function ticket(app, key, resource, permitted=true, projectId,projectIds) {
    return management.evaluate(({app,key,resource,permitted,projectId,projectIds})=>document.querySelector('[data-v-app]').__vue_app__.config.globalProperties.$pinia._s.get('embedSystems')
      .issue(app,key,resource,{employeeId:'TMS-051',mayAccessPage:permitted,projectIds},projectId),{app,key,resource,permitted,projectId,projectIds});
  }
  await assert.rejects(ticket(appId,firstKey,'project-chat',true,'P001'),/不正确/);
  await systemRow.getByText('已启用',{exact:true}).waitFor();
  await btn(page,'返回我的数字人').click();
  const chatId=await copyId(chat),chatCode=sample(appId,chatId);
  assert.match(chatId,/^project-chat:[^:]+$/);
  await assert.rejects(ticket(appId,secret,chatId),/没有可访问/);
  await assert.rejects(ticket(appId,secret,'project-chat:other:P001'),/无权/);
  await btn(chat,'预览').click();
  await btn(page,'打开项目对话数字人').click();
  const chooser=page.getByRole('combobox',{name:'切换聊天项目',exact:true});
  await chooser.selectOption('P001');
  async function message(scope,text){
    await scope.getByLabel('数字人消息').fill(text);
    await btn(scope,'发送消息').click();
    return scope.locator('.dh-log p').last().innerText();
  }
  assert.match(await message(page,'统计发货量'),/发货总量/);
  assert.match(await message(page,'按日期展示近30天'),/近 30 天[\s\S]*按日期/);
  for(const t of ['帮我做任务','请导入运单','召唤车辆技能'])assert.match(await message(page,t),/不执行任务/);
  assert.equal(await page.locator('.dh-widget nav,.dh-widget input[type=file],.dh-widget .dh-skill-list').count(),0);
  await page.getByLabel('数字人消息').fill('发货量草稿');
  await chooser.selectOption({label:'默认项目'});
  assert.equal(await workspaceId(),'P001');
  assert.equal(await page.locator('.dh-log .mine').count(),0);
  assert.equal(await page.getByLabel('数字人消息').inputValue(),'');
  assert.match(await message(page,'统计发货量'),/默认项目/);
  await chooser.selectOption('P001');
  assert.equal(await page.getByLabel('数字人消息').inputValue(),'发货量草稿');
  assert.equal(await page.locator('.dh-log .mine').count(),5);
  await btn(chat,'结束预览').click();
  await switchWorkspace(page,'默认项目');
  await btn(page,'我的数字人').click();
  assert.equal(await chat.count(),1);
  const secondProject=await workspaceId();
  assert.notEqual(secondProject,'P001');
  assert.equal(await copyId(chat),chatId);
  const legacyChatId=chatId+':'+encodeURIComponent(secondProject);
  const otherChatTicket=await ticket(appId,secret,legacyChatId);
  await assert.rejects(management.evaluate(({appId,otherChatTicket})=>document.querySelector('[data-v-app]').__vue_app__.config.globalProperties.$pinia._s.get('embedSystems').redeem(appId,'project-chat',otherChatTicket,'P001'),{appId,otherChatTicket}),/无效/);
  await btn(chat,'预览').click();await btn(page,'打开项目对话数字人').click();
  assert.equal(await page.locator('.dh-log .mine').count(),0);
  await switchWorkspace(page,'华东干线在途监控');await btn(page,'我的数字人').click();
  await btn(page,'创建第一个数字人功能').click();
  await page.getByRole('button',{name:/到货准时看板/}).click();
  await page.getByLabel('页面名称').fill('履约分析');
  await page.getByLabel('页面需求').fill('添加到货准时看板，按承运商展示近 15 天的数据');
  await btn(page,'开始生成').click();await page.waitForURL(/edit=/);
  const id=new URL(page.url()).searchParams.get('edit');
  pageAddress=base+'/embed/digital-human/'+id;
  const key='iovagent:human-studio:v1:'+id;
  const libraryPage=await context.newPage();await libraryPage.goto(base+'/index/my-humans');
  const table=libraryPage.getByRole('region',{name:/^我的数字人功能/}).getByRole('table');
  await table.getByRole('columnheader',{name:'已发布版本',exact:true}).waitFor();
  assert.deepEqual(await table.getByRole('columnheader').allInnerTexts(),['名称','页面 ID','项目','最新状态','已发布版本','更新时间','操作']);
  assert.equal(await copyId(table.getByRole('row').filter({hasText:'履约分析'}),libraryPage),id);
  await assert.rejects(ticket(appId,secret,id),/无法访问/);
  const versionColumn=await table.getByRole('columnheader',{name:'已发布版本',exact:true}).evaluate(th=>th.cellIndex);
  const checkStatus=label=>table.getByRole('row').filter({hasText:'履约分析'}).getByRole('cell',{name:label,exact:true}).waitFor();
  const versionCell=table.getByRole('row').filter({hasText:'履约分析'}).getByRole('cell').nth(versionColumn);
  async function checkVersion(value){await versionCell.and(table.getByRole('cell',{name:value,exact:true})).waitFor();}
  await checkVersion('-');
  await checkStatus('草稿');await page.getByText('草稿',{exact:true}).waitFor();
  assert(await btn(page,'提交审核').isDisabled());
  const draftPreview=page.getByRole('region',{name:'草稿预览'});
  await draftPreview.getByRole('heading',{name:'到货准时看板'}).waitFor();
  await draftPreview.getByText(/近 15 天/).waitFor();
  assert.equal(await page.locator('.dh-widget').count(),0);
  assert.equal(await page.getByLabel('嵌入方式').count(),0);
  await page.getByLabel('页面调整要求').fill('尚未发送的调整');
  await btn(page,'收起编排栏').click();await btn(page,'展开编排栏').click();
  assert.equal(await page.getByLabel('页面调整要求').inputValue(),'尚未发送的调整');
  await question('新增发货统计，按承运商展示近30天，使用表格，添加搜索和导出按钮，蓝色主题');
  await draftPreview.getByRole('heading',{name:'发货统计'}).waitFor();
  await draftPreview.getByLabel('搜索承运商').fill('安捷');
  assert.equal(await draftPreview.locator('tbody tr').count(),1);
  await btn(draftPreview,'到货准时看板').click();
  await question('把当前页面改为近 12 天，折线图');
  await draftPreview.getByText(/近 12 天/).waitFor();await draftPreview.locator('.dh-line').waitFor();
  assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).draft.boards.length,key),1);
  await saveDraft();await checkStatus('草稿');await checkVersion('-');
  await page.reload();await btn(page,'提交审核').waitFor();
  assert(await btn(page,'保存修改').isDisabled());
  assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).draft.boards.length,key),2);
  await btn(page,'提交审核').click();await btn(page,'取消').click();await checkStatus('草稿');
  await ops.goto(base+'/agent-ops');await ops.getByRole('button',{name:/页面发布/}).click();
  await ops.getByLabel('搜索发布记录').fill('CID00000206');assert.equal(await btn(ops,'处理版本').count(),0);
  await installed.goto(base+'/index/digital-human/'+id);
  await installed.getByText('当前项目未装配此数字人').waitFor();
  assert.equal(await page.getByText('协作人员',{exact:true}).count(),0);
  // A second login can submit the same project draft. Its isolated storage leaves the first test flow intact.
  const sharedDraft=await browser.newContext({storageState:await context.storageState()});
  const colleague=await sharedDraft.newPage();
  await signIn(colleague,'周明');
  await colleague.goto(base+'/index/my-humans?edit='+id);
  await btn(colleague,'提交审核').click();await btn(colleague,'确认提交').click();
  await colleague.getByText('待审核',{exact:true}).waitFor();
  assert.equal(await colleague.evaluate(k=>JSON.parse(localStorage.getItem(k)).events.at(-1).actor,key),'周明');
  await sharedDraft.close();
  await submit();await checkVersion('-');await checkStatus('待审核');
  await page.getByText('待审核',{exact:true}).waitFor();
  await installed.getByText(/页面尚未发布/).waitFor();
  const featureNav=installed.getByRole('navigation',{name:'数字人功能'});
  const installedButton=featureNav.getByRole('button',{name:/履约分析.*预览/});
  await installedButton.waitFor();
  {
    const isolate=await browser.newContext({storageState:await context.storageState()});
    const viewer=await isolate.newPage();await signIn(viewer,'周明');
    await viewer.goto(base+'/index/my-humans');
    await switchWorkspace(viewer,'华东干线在途监控');
    await viewer.goto(base+'/index/digital-human/'+id);
    await viewer.getByText(/页面尚未发布/).waitFor();
    await viewer.goto(base+'/index/my-humans/embeds');
    const shared=viewer.getByRole('row').filter({hasText:'运输 TMS'});await btn(shared,'配置').click();
    await viewer.getByRole('dialog').getByLabel('系统名称').waitFor();await btn(viewer.getByRole('dialog'),'取消').click();
    await btn(viewer,'添加接入系统').click();await viewer.getByRole('dialog').getByLabel('系统名称').waitFor();
    await isolate.close();
  }
  const featureSpecs=await featureNav.getByRole('button').evaluateAll(nodes=>nodes.map(node=>{
    const s=getComputedStyle(node),label=node.querySelector('.nav-label').getBoundingClientRect();
    return [s.fontSize,s.lineHeight,s.fontWeight,node.offsetHeight,s.paddingLeft,label.left,node.querySelector('svg').getBoundingClientRect().width];
  }));
  assert(featureSpecs.every(spec=>JSON.stringify(spec)===JSON.stringify(featureSpecs[0])));
  assert.equal(await installed.locator('.dh-widget').count(),0);
  await btn(installed,'发货统计').click();await installed.getByLabel('搜索承运商').fill('安捷');
  assert.equal(await installed.locator('.dh-board tbody tr').count(),1);
  const down=installed.waitForEvent('download');await btn(installed,'导出').click();assert.equal((await down).suggestedFilename(),'发货统计.csv');
  const external=await context.newPage();await external.goto(pageAddress);
  await external.getByText(/单独打开页面地址/).waitFor();
  await btn(ops,'处理版本').click();await ops.getByRole('dialog').getByText(/提交内容：.*到货准时看板.*发货统计/).waitFor();
  assert.equal(await ops.getByRole('dialog').locator('.dh-widget').count(),0);
  await btn(ops,'审核通过').click();await ops.getByLabel('部署 URL').waitFor();await checkStatus('待审核');await checkVersion('-');await publish('1.0');await checkVersion('1.0');await checkStatus('已发布');await page.getByText('已发布',{exact:true}).waitFor();
  await external.reload();await external.getByText(/单独打开页面地址/).waitFor();
  assert.equal(await external.locator('.dh-board, .dh-deployed-page').count(),0);
  await installed.getByText(/页面尚未发布/).waitFor({state:'hidden'});
  const sys=management.getByRole('row').filter({hasText:'运输 TMS'});
  const pageCode=sample(appId,id),jsCode=pageCode;
  const memberCtx=await browser.newContext({storageState:await context.storageState()});
  const member=await memberCtx.newPage();await signIn(member,'研发同事');
  await member.goto(base+'/index/my-humans');await switchWorkspace(member,'华东干线在途监控');await btn(member,'我的数字人').click();
  const publicRow=member.getByRole('row').filter({hasText:'履约分析'});
  assert.equal(await publicRow.locator('.dh-page-id code').innerText(),id);
  assert.equal(await btn(publicRow,'嵌入数字人').count(),0);
  assert.equal(await member.getByLabel('App Secret').count(),0);await memberCtx.close();
  assert(jsCode.includes('DakaEmbed.mount'));assert(chatCode.includes(chatId));
  const customerMenus=new Map();
  host=createServer((req,res)=>{res.setHeader('Content-Type','text/html;charset=utf-8');res.end('<!doctype html><meta name="viewport" content="width=device-width"><button onclick="this.textContent=2">宿主页操作</button>'+(customerMenus.get(req.url) ?? (req.url==='/page'?pageCode:req.url==='/sdk'?jsCode:chatCode)));});
  await new Promise(resolve=>host.listen(0,'127.0.0.1',resolve));
  const other=await browser.newContext({viewport:{width:390,height:844}}),site=await other.newPage();
  const origin='http://127.0.0.1:'+host.address().port;
  await site.goto(origin);await btn(site,'宿主页操作').click();await btn(site,'2').waitFor();
  const frame=site.frameLocator('iframe');
  await frame.getByText('当前员工没有页面访问权限。').waitFor();assert.equal(await frame.locator('.dh-widget').count(),0);
  await site.goto(origin+'/page');await frame.getByText('当前员工没有页面访问权限。').waitFor();assert.equal(await frame.locator('.dh-board, .dh-deployed-page').count(),0);
  // Only the customer host requests a ticket.
  async function customerPage(app, key, resource, code,projectIds=['P001',secondProject]) {
    const p=await context.newPage();
    const path='/customer/'+customerMenus.size;customerMenus.set(path,code);
    await p.route(origin+'/api/digital-human/embed-session',async r=>{
      assert.equal(r.request().postDataJSON().pageId,resource);
      await r.fulfill({json:{token:await ticket(app,key,resource,true,undefined,projectIds)}});
    });
    await p.goto(origin+path);
    return p;
  }
  await assert.rejects(ticket(appId,secret,id,false),/无.*权限|没有.*权限/);
  const consume=(raw,expire=false)=>management.evaluate(async({app,id,raw,expire})=>{
    const original=Date.now;if(expire)Date.now=()=>original()+61_000;
    try{return await document.querySelector('[data-v-app]').__vue_app__.config.globalProperties.$pinia._s.get('embedSystems').redeem(app,id,raw);}
    finally{Date.now=original;}
  },{app:appId,id,raw,expire});
  const once=await ticket(appId,secret,id);await consume(once);
  await assert.rejects(consume(once),/无效|过期/);
  await assert.rejects(consume(await ticket(appId,secret,id),true),/过期/);
  for (const [resource,ids] of [[chatId,['P001',secondProject]],[chatId,['P001']],[legacyChatId,[secondProject]]]){
    const hostPage=await customerPage(appId,secret,resource,sample(appId,resource),ids);
    const widget=hostPage.frameLocator('iframe');
    await btn(widget,'打开项目对话数字人').click();
    const select=widget.getByRole('combobox',{name:'切换聊天项目'});
    assert.deepEqual((await select.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value))).sort(),[...ids].sort());
    if(ids.length>1){
      await select.selectOption('P001');await message(widget,'统计发货量');
      await select.selectOption(secondProject);assert.equal(await widget.locator('.dh-log .mine').count(),0);
      assert.match(await message(widget,'统计发货量'),/默认项目/);
    }
    await hostPage.close();
  }
  const wrapper=await customerPage(appId,secret,id,jsCode);
  await live(wrapper.frameLocator('iframe')).waitFor();
  await sys.getByText('已启用',{exact:true}).waitFor();
  const embedded=await customerPage(appId,secret,id,pageCode);
  const verifiedPage=embedded.frameLocator('iframe');
  await live(verifiedPage).waitFor();
  const control=await context.newPage();await control.goto(base+'/index/my-humans/embeds');
  const controlRow=control.getByRole('row').filter({hasText:'运输 TMS'});
  await btn(controlRow,'停用').click();await btn(control,'确认停用').click();
  await verifiedPage.getByText(/授权已失效/).waitFor();await wrapper.frameLocator('iframe').getByText(/授权已失效/).waitFor();await wrapper.close();
  await sys.getByText('已停用',{exact:true}).waitFor();
  await btn(controlRow,'启用').click();await btn(control,'确认启用').click();
  await embedded.reload();await live(verifiedPage).waitFor();
  await btn(page,'继续修改').click();await checkStatus('草稿');await checkVersion('1.0');await question('删除发货统计');await saveDraft();await submit();await checkStatus('待审核');await checkVersion('1.0');
  await ops.getByRole('row').filter({hasText:'待审核'}).getByRole('cell',{name:'1.1',exact:true}).waitFor();
  await live(installed).waitFor();await btn(installed,'验收新版').click();await installed.getByText(/页面尚未发布/).waitFor();assert.equal(await btn(installed,'发货统计').count(),0);
  await live(verifiedPage).waitFor();
  await btn(ops,'处理版本').click();await btn(ops,'退回修改').click();await ops.getByText('请填写退回原因。').waitFor();
  await ops.getByLabel('审核意见').fill('请保留发货统计');await btn(ops,'退回修改').click();
  await page.getByText('审核意见：请保留发货统计').waitFor();await checkStatus('已退回');await checkVersion('1.0');await live(installed).waitFor();

  // Approval alone never replaces the active release; both entries switch on publication or rollback.
  await btn(page,'继续修改').click();await saveDraft();await submit();await approve();await btn(ops.getByRole('dialog'),'关闭').click();await checkStatus('待审核');await checkVersion('1.0');
  await installed.goto(base+'/index/digital-human/'+id);await live(installed).waitFor();await live(verifiedPage).waitFor();
  await btn(ops,'处理版本').click();await publish('1.2');await checkVersion('1.2');
  await live(installed,'1.2').waitFor();await live(verifiedPage,'1.2').waitFor();
  await btn(ops,'管理正式版').click();await ops.getByLabel('恢复已发布版本').selectOption('1');await btn(ops,'回滚版本').click();await btn(ops,'确认回滚').click();await checkVersion('1.0');await libraryPage.close();
  await btn(ops,'管理正式版').click();assert.equal(await ops.getByLabel('部署 URL').inputValue(),releaseUrl('1.0'));await btn(ops.getByRole('dialog'),'关闭').click();
  await live(installed).waitFor();await live(verifiedPage).waitFor();
  assert.equal(await btn(controlRow,'删除').count(),0);
  await btn(control,'添加接入系统').click();await control.getByLabel('系统名称').fill('供应商门户');
  const otherCredentials=control.getByRole('dialog',{name:'添加接入系统'});await btn(otherCredentials,'复制密钥').waitFor();
  const portalId=await otherCredentials.getByLabel('App ID').inputValue();
  const otherSecret=await otherCredentials.getByLabel('App Secret').inputValue();await btn(otherCredentials,'创建').click();
  await control.getByRole('row').filter({hasText:'供应商门户'}).getByText('已启用',{exact:true}).waitFor();
  await btn(controlRow,'停用').click();await btn(control,'确认停用').click();
  await btn(controlRow,'删除').click();await btn(control,'取消').click();
  await controlRow.getByText('已停用',{exact:true}).waitFor();
  await btn(controlRow,'删除').click();
  await btn(sys,'启用').click();await btn(management,'确认启用').click();
  await btn(control,'确认删除').click();await control.getByText('请先停用接入系统，再删除。').waitFor();
  await btn(controlRow,'停用').click();await btn(control,'确认停用').click();
  await btn(controlRow,'删除').click();await btn(control,'确认删除').click();await sys.waitFor({state:'detached'});
  await control.reload();await btn(control,'添加接入系统').waitFor();assert.equal(await controlRow.count(),0);
  assert.equal(await control.evaluate(id=>localStorage.getItem('iovagent:embed-system:v1:'+id),appId),null);
  const surviving=await customerPage(portalId,otherSecret,chatId,sample(portalId,chatId));
  await btn(surviving.frameLocator('iframe'),'打开项目对话数字人').click();await surviving.close();
  await live(installed).waitFor();
  const liveWindow=await customerPage(portalId,otherSecret,id,pageCode.replaceAll(appId,portalId));
  await live(liveWindow.frameLocator('iframe')).waitFor();
  const legacy=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  for(const [oldStage,expected] of [['草稿','草稿'],['待提交','草稿'],['待审核','待审核'],['待部署','待审核'],['部署失败','待审核']]){
    const legacyId='legacy-'+oldStage;
    await page.evaluate(({legacy,oldStage,legacyId})=>{
      const r={...legacy,id:legacyId,draft:{...legacy.draft,name:legacyId},published:undefined,stage:oldStage};
      localStorage.setItem('iovagent:human-studio:v1:'+legacyId,JSON.stringify(r));
    },{legacy,oldStage,legacyId});
    await page.goto(base+'/index/my-humans?edit='+legacyId);
    await page.locator('.dh-section-head').getByText(expected,{exact:true}).waitFor();
    assert.equal(await page.locator('.dh-experience').count(),1);
    if(['待部署','部署失败'].includes(oldStage)){
      await ops.getByLabel('搜索发布记录').fill(legacyId);await ops.getByRole('cell',{name:'待发布',exact:true}).waitFor();
      await btn(ops,'处理版本').click();await ops.getByLabel('部署 URL').waitFor();await btn(ops.getByRole('dialog'),'关闭').click();
    }
  }
  await page.goto(base+'/index/my-humans?edit='+id);
  await btn(page,'下线').click();await btn(page,'确认下线').click();
  await installed.getByText('当前项目未装配此数字人').waitFor();await liveWindow.frameLocator('iframe').getByText('功能已下线。').waitFor();assert.equal(await liveWindow.frameLocator('iframe').locator('.dh-board').count(),0);await liveWindow.close();
  const retired=await context.newPage();await retired.route('**/retired-menu',r=>r.fulfill({contentType:'text/html;charset=utf-8',body:pageCode}));await retired.route('**/api/digital-human/embed-session',r=>r.fulfill({status:410}));await retired.goto(base+'/retired-menu');await retired.frameLocator('iframe').getByText('功能已下线。').waitFor();await retired.close();
  await btn(page,'返回列表').click();
  const row=page.getByRole('row').filter({hasText:'履约分析'}).filter({hasText:'草稿'});
  await page.reload();await row.waitFor();assert.equal(await row.getByRole('cell').nth(versionColumn).innerText(),'1.0');
  assert.equal(await btn(row,'嵌入数字人').count(),0);
  assert.equal(await btn(row,'删除').count(),0);
  const retained=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  for(const field of ['messages','published','releases','submissions'])assert.deepEqual(retained[field],legacy[field]);
  assert.deepEqual(retained.draft,legacy.published.design);
  await btn(row,'编辑').click();
  await page.getByText('草稿',{exact:true}).waitFor();await saveDraft();await submit();
  await page.getByText('待审核',{exact:true}).waitFor();await btn(page,'返回列表').click();
  await btn(chat,'预览').click();await btn(page,'打开项目对话数字人').waitFor();
  await external.goto(base+'/embed/project-chat/test/P001?app='+appId+'#release=old');
  await external.getByText(/单独打开页面地址/).waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS: project preview, system management, direct page IDs, JS SDK guide, single-use tokens for chat and pages, permissions, deployment, rollback, revocation, migration and offline.');
}finally{await browser.close();host?.close();}
