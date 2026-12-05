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
const question=async text=>{await page.getByLabel('页面调整要求').fill(text);await btn(page,'发送调整要求').click();};
const copyLabel='复制 iframe 嵌入代码';
async function copyFrom(scope,label=copyLabel,mode='iframe'){
  await page.bringToFront();
  await page.evaluate(()=>navigator.clipboard.writeText('clipboard-before-preview'));
  await btn(scope,label).click();
  const dialog=page.getByRole('dialog',{name:'嵌入数字人',exact:true});
  await dialog.getByLabel('嵌入方式').selectOption(mode);
  assert.equal(await dialog.getByText('接入说明',{exact:true}).count(),0);
  assert.equal(await dialog.getByLabel('内置功能标识',{exact:true}).count(),0);
  assert.equal(await dialog.getByLabel('页面 ID',{exact:true}).count(),label===copyLabel?0:1);
  const displayed=await dialog.getByLabel('嵌入代码',{exact:true}).inputValue();
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'clipboard-before-preview');
  await btn(dialog,'复制嵌入代码').click();
  const message=page.getByText('嵌入代码已复制',{exact:true}).last();
  await message.waitFor();
  const result=await page.evaluate(()=>navigator.clipboard.readText());
  assert.equal(result,displayed);
  await btn(dialog,'关闭').click();
  assert.match(result,mode==='iframe'?/^<iframe /:/DakaEmbed\.mount/);assert.match(result,/appId: "app_/);assert(!/#release=|sk_|ticket=/.test(result));
  return result;
}
async function saveDraft(){
  assert(await btn(page,'提交审核').isDisabled());
  await btn(page,'保存修改').click();await page.getByRole('status').filter({hasText:'修改已保存'}).first().waitFor();
}
async function submit(){await btn(page,'提交审核').click();const d=page.getByRole('dialog',{name:'提交审核'});assert.equal(await d.getByLabel('指定验收人').count(),0);await btn(d,'确认提交').click();}
let pageAddress;
async function checkOpsAddress(){
  const field=ops.getByLabel('页面地址',{exact:true});
  assert.equal(await field.inputValue(),pageAddress);
  assert(await field.evaluate(el=>el.readOnly));
  assert.equal(await ops.getByLabel('正式页面 URL',{exact:true}).count(),0);
  assert.equal(await ops.getByLabel('嵌入 URL',{exact:true}).count(),0);
}
async function deploy(ok){
  await btn(ops,'处理版本').click();
  await checkOpsAddress();
  await ops.getByLabel('部署记录').fill(ok?'REL-42 验收通过':'发布包未通过验收');
  await btn(ops,ok?'确认部署成功':'记录部署失败').click();
}
async function approve(){await btn(ops,'处理版本').click();await btn(ops,'审核通过').click();}
async function publish(){await btn(ops,'处理版本').click();await checkOpsAddress();await btn(ops,'发布').click();await btn(ops,'确认发布').click();}
let host;
try{
  await page.addInitScript(()=>localStorage.setItem('iovagent_login_user','林晨'));
  await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:base});
  await page.goto(base+'/index/my-humans');
  await page.getByRole('combobox',{name:'切换项目'}).selectOption('P001');
  await btn(page,'我的数字人').click();
  const chat=page.getByRole('region',{name:'项目聊天',exact:true});
  const pages=page.getByRole('region',{name:/^我的数字人功能/});
  await chat.getByText('项目对话数字人',{exact:true}).waitFor();
  assert.deepEqual(await chat.getByRole('button').allInnerTexts(),['预览',copyLabel]);
  assert.equal(await pages.getByText('项目对话数字人',{exact:true}).count(),0);
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:844});
    await page.waitForFunction(w=>innerWidth===w && !!document.querySelector('.compact-workspace')===(w<=700),width);
    const top=await chat.boundingBox(),bottom=await pages.boundingBox();
    assert(top.y+top.height<=bottom.y+1 && top.x===bottom.x && top.width===bottom.width);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.setViewportSize({width:1440,height:900});
  await btn(chat,copyLabel).click();await btn(page,'管理接入系统').click();
  await btn(page,'添加接入系统').click();
  const create=page.getByRole('dialog',{name:'添加接入系统'});await btn(create,'复制密钥').waitFor();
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
    assertNoStoredSecret(r);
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
  assert.deepEqual(await page.getByRole('columnheader').allTextContents(),['接入系统 / App ID','环境','状态','操作']);
  await btn(systemRow,'配置').click();await btn(page,'更换密钥').click();await btn(page,'确认更换').click();
  const secret=await credentials.getByLabel('App Secret').inputValue();assert.notEqual(secret,firstKey);
  await btn(credentials,'完成').click();
  const management=await context.newPage();await management.goto(base+'/index/my-humans/embeds');
  await btn(management,'添加接入系统').waitFor();
  async function ticket(app, key, resource, permitted=true, projectId) {
    return management.evaluate(({app,key,resource,permitted,projectId})=>document.querySelector('[data-v-app]').__vue_app__.config.globalProperties.$pinia._s.get('embedSystems')
      .issue(app,key,resource,{employeeId:'TMS-051',mayAccessPage:permitted},projectId),{app,key,resource,permitted,projectId});
  }
  await assert.rejects(ticket(appId,firstKey,'project-chat',true,'P001'),/不正确/);
  await systemRow.getByText('已启用',{exact:true}).waitFor();
  await btn(page,'返回我的数字人').click();
  const chatCode=await copyFrom(chat);
  await btn(chat,'预览').click();
  await btn(page,'打开项目对话数字人').click();
  async function message(scope,text){
    await scope.getByLabel('数字人消息').fill(text);
    await btn(scope,'发送消息').click();
    return scope.locator('.dh-log p').last().innerText();
  }
  assert.match(await message(page,'统计发货量'),/发货总量/);
  assert.match(await message(page,'按日期展示近30天'),/近 30 天[\s\S]*按日期/);
  for(const t of ['帮我做任务','请导入运单','召唤车辆技能'])assert.match(await message(page,t),/不执行任务/);
  assert.equal(await page.locator('.dh-widget nav,.dh-widget input[type=file],.dh-widget .dh-skill-list').count(),0);
  const switcher=page.getByRole('combobox',{name:'切换项目'});
  await switcher.selectOption({label:'默认项目'});
  await btn(page,'我的数字人').click();
  assert.equal(await chat.count(),1);
  const secondProject=await switcher.inputValue(),secondChat=await copyFrom(chat);
  assert(secondChat.includes(appId)&&secondChat.includes(secondProject));
  const otherChatTicket=await ticket(appId,secret,'project-chat',true,secondProject);
  await assert.rejects(management.evaluate(({appId,otherChatTicket})=>document.querySelector('[data-v-app]').__vue_app__.config.globalProperties.$pinia._s.get('embedSystems').redeem(appId,'project-chat',otherChatTicket,'P001'),{appId,otherChatTicket}),/无效/);
  await btn(chat,'预览').click();await btn(page,'打开项目对话数字人').click();
  assert.equal(await page.locator('.dh-log .mine').count(),0);
  await switcher.selectOption('P001');await btn(page,'我的数字人').click();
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
  await table.getByRole('columnheader',{name:'当前版本号',exact:true}).waitFor();
  assert.deepEqual(await table.getByRole('columnheader').allInnerTexts(),['名称','系统接入','项目','状态','当前版本号','更新时间','操作']);
  const versionColumn=await table.getByRole('columnheader',{name:'当前版本号',exact:true}).evaluate(th=>th.cellIndex);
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
  assert.equal(await btn(page,copyLabel).count(),0);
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
  await colleague.addInitScript(()=>localStorage.setItem('iovagent_login_user','周明'));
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
    const viewer=await isolate.newPage();await viewer.addInitScript(()=>localStorage.setItem('iovagent_login_user','周明'));
    await viewer.goto(base+'/index/my-humans');
    await viewer.getByRole('combobox',{name:'切换项目'}).selectOption('P001');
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
  await btn(ops,'审核通过').click();await deploy(false);await ops.getByRole('table').getByText('部署失败',{exact:true}).waitFor();await checkStatus('待审核');await deploy(true);await checkVersion('-');await publish();await checkVersion('1.0');await checkStatus('已发布');await page.getByText('已发布',{exact:true}).waitFor();
  await external.reload();await external.getByText(/单独打开页面地址/).waitFor();
  assert.equal(await external.locator('.dh-board').count(),0);
  await installed.getByText(/页面尚未发布/).waitFor({state:'hidden'});
  const sys=management.getByRole('row').filter({hasText:'运输 TMS'});
  const pageCode=await copyFrom(page,'嵌入数字人');
  const jsCode=await copyFrom(page,'嵌入数字人','js');
  const memberCtx=await browser.newContext({storageState:await context.storageState()});
  const member=await memberCtx.newPage();await member.addInitScript(()=>localStorage.setItem('iovagent_login_user','研发同事'));
  await member.goto(base+'/index/my-humans');await member.getByRole('combobox',{name:'切换项目'}).selectOption('P001');await btn(member,'我的数字人').click();
  const publicRow=member.getByRole('row').filter({hasText:'履约分析'});await btn(publicRow,'嵌入数字人').click();await member.getByLabel('嵌入 URL').waitFor();
  assert.equal(await member.getByLabel('页面 ID',{exact:true}).inputValue(),id);
  assert.equal(await member.getByLabel('嵌入 URL').inputValue(),pageAddress);
  assert.equal(await member.getByLabel('App Secret').count(),0);await memberCtx.close();
  assert(jsCode.includes('DakaEmbed.mount'));assert(chatCode.includes('/embed/project-chat/'));
  const customerMenus=new Map();
  host=createServer((req,res)=>{res.setHeader('Content-Type','text/html;charset=utf-8');res.end('<!doctype html><meta name="viewport" content="width=device-width"><button onclick="this.textContent=2">宿主页操作</button>'+(customerMenus.get(req.url) ?? (req.url==='/page'?pageCode:req.url==='/sdk'?jsCode:chatCode)));});
  await new Promise(resolve=>host.listen(0,'127.0.0.1',resolve));
  const other=await browser.newContext({viewport:{width:390,height:844}}),site=await other.newPage();
  const origin='http://127.0.0.1:'+host.address().port;
  await site.goto(origin);await btn(site,'宿主页操作').click();await btn(site,'2').waitFor();
  const frame=site.frameLocator('iframe');
  await frame.getByText('当前员工没有页面访问权限。').waitFor();assert.equal(await frame.locator('.dh-widget').count(),0);
  await site.goto(origin+'/page');await frame.getByText('当前员工没有页面访问权限。').waitFor();assert.equal(await frame.locator('.dh-board').count(),0);
  // Only the customer host requests a ticket.
  async function customerPage(app, key, resource, code) {
    const p=await context.newPage();
    const path='/customer/'+customerMenus.size;customerMenus.set(path,code);
    await p.route(origin+'/api/digital-human/embed-session',async r=>{
      assert.equal(r.request().postDataJSON().pageId,resource);
      await r.fulfill({json:{ticket:await ticket(app,key,resource,true,r.request().postDataJSON().projectId)}});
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
  const secondHost=await customerPage(appId,secret,'project-chat',secondChat);
  await btn(secondHost.frameLocator('iframe'),'打开项目对话数字人').waitFor();await secondHost.close();
  const wrapper=await customerPage(appId,secret,id,jsCode);
  await btn(wrapper.frameLocator('iframe'),'发货统计').waitFor();
  await sys.getByText('已启用',{exact:true}).waitFor();
  const embedded=await customerPage(appId,secret,id,pageCode);
  const verifiedPage=embedded.frameLocator('iframe');
  await btn(verifiedPage,'发货统计').click();await verifiedPage.getByRole('heading',{name:'发货统计'}).waitFor();
  const control=await context.newPage();await control.goto(base+'/index/my-humans/embeds');
  const controlRow=control.getByRole('row').filter({hasText:'运输 TMS'});
  await btn(controlRow,'停用').click();await btn(control,'确认停用').click();
  await verifiedPage.getByText(/授权已失效/).waitFor();await wrapper.frameLocator('iframe').getByText(/授权已失效/).waitFor();await wrapper.close();
  await sys.getByText('已停用',{exact:true}).waitFor();
  await btn(controlRow,'启用').click();await btn(control,'确认启用').click();
  await embedded.reload();await btn(verifiedPage,'发货统计').waitFor();
  await btn(page,'继续修改').click();await checkStatus('草稿');await checkVersion('1.0');await question('删除发货统计');await saveDraft();await submit();await checkStatus('待审核');await checkVersion('1.0');
  await ops.getByRole('row').filter({hasText:'待审核'}).getByRole('cell',{name:'1.1',exact:true}).waitFor();
  await btn(installed,'发货统计').waitFor();await btn(installed,'验收新版').click();await installed.getByText(/页面尚未发布/).waitFor();assert.equal(await btn(installed,'发货统计').count(),0);
  await btn(verifiedPage,'发货统计').waitFor();
  await btn(ops,'处理版本').click();await btn(ops,'退回修改').click();await ops.getByText('请填写退回原因。').waitFor();
  await ops.getByLabel('审核意见').fill('请保留发货统计');await btn(ops,'退回修改').click();
  await page.getByText('审核意见：请保留发货统计').waitFor();await checkStatus('已退回');await checkVersion('1.0');await btn(installed,'发货统计').waitFor();

  // Failed deployment must not replace either active version; rollback uses the same page and session.
  await btn(page,'继续修改').click();await saveDraft();await submit();await approve();await deploy(false);await checkStatus('待审核');await checkVersion('1.0');
  await installed.goto(base+'/index/digital-human/'+id);await btn(installed,'发货统计').waitFor();await btn(verifiedPage,'发货统计').waitFor();
  await deploy(true);await publish();await checkVersion('1.2');
  await btn(installed,'发货统计').waitFor({state:'hidden'});await btn(verifiedPage,'发货统计').waitFor({state:'hidden'});
  await btn(ops,'管理正式版').click();await ops.getByLabel('恢复已发布版本').selectOption('1');await btn(ops,'回滚版本').click();await btn(ops,'确认回滚').click();await checkVersion('1.0');await libraryPage.close();
  await btn(ops,'管理正式版').click();await checkOpsAddress();await btn(ops.getByRole('dialog'),'关闭').click();
  await btn(installed,'发货统计').waitFor();await btn(verifiedPage,'发货统计').waitFor();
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
  const surviving=await customerPage(portalId,otherSecret,'project-chat',chatCode.replaceAll(appId,portalId));
  await btn(surviving.frameLocator('iframe'),'打开项目对话数字人').click();await surviving.close();
  await btn(installed,'发货统计').waitFor();
  const liveWindow=await customerPage(portalId,otherSecret,id,pageCode.replaceAll(appId,portalId));
  await btn(liveWindow.frameLocator('iframe'),'发货统计').waitFor();
  const legacy=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  for(const [oldStage,expected] of [['草稿','草稿'],['待提交','草稿'],['待审核','待审核']]){
    const legacyId='legacy-'+oldStage;
    await page.evaluate(({legacy,oldStage,legacyId})=>{
      const r={...legacy,id:legacyId,draft:{...legacy.draft,name:legacyId},published:undefined,stage:oldStage};
      localStorage.setItem('iovagent:human-studio:v1:'+legacyId,JSON.stringify(r));
    },{legacy,oldStage,legacyId});
    await page.goto(base+'/index/my-humans?edit='+legacyId);
    await page.locator('.dh-section-head').getByText(expected,{exact:true}).waitFor();
    assert.equal(await page.locator('.dh-experience').count(),1);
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
  console.log('PASS: project preview, system management, single-use tickets, customer iframe and JS SDK, permissions, deployment, rollback, revocation, migration and offline.');
}finally{await browser.close();host?.close();}
