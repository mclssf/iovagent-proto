import assert from 'node:assert/strict';

// Run against a local Vite server. PLAYWRIGHT_MODULE can point to an existing installation.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.APP_URL || 'http://127.0.0.1:5811';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  const project = page.getByRole('combobox', {name:'切换项目'});
  const currentProjectId=()=>page.evaluate(async()=>{const {agentWorkData}=await import('/src/pinia/agentWork.ts');return agentWorkData().currentProjectId;});
  async function selectProject(id){const name=await page.evaluate(async id=>{const {agentWorkData}=await import('/src/pinia/agentWork.ts');return agentWorkData().projects.find(p=>p.id===id).name;},id);await page.locator('.project-switcher .el-select__wrapper').click();await project.fill(name);await page.getByRole('option',{name,exact:true}).click();}

  const action = name => page.getByRole('button', {name, exact:true});
  const recent = page.locator('aside button[title="修改标题"]');
  const input = page.locator('main textarea:visible').first();
  async function login(name) {
    await page.goto(base + '/login');
    await page.getByPlaceholder('请输入用户名').fill(name);
    await page.getByPlaceholder('请输入密码').fill('workspace-check');
    await action('登录').click();
    await project.waitFor();
  }
  await login('workspace-check-a');
  const primary = page.getByRole('navigation', {name:'主导航'});
  const features = page.getByRole('navigation', {name:'数字人功能'});
  async function checkNavMetrics(){
    for (const selector of ['.nav-primary','.nav-secondary','.nav-history-title','.nav-caption']){
      const specs=await page.locator('#project-navigation '+selector).evaluateAll(nodes=>nodes.map(n=>{
        const style=getComputedStyle(n);
        return [n.getBoundingClientRect().left,n.offsetHeight,style.fontSize,style.fontWeight,style.lineHeight,style.paddingLeft,style.gap];
      }));
      assert(specs.length>1);
      assert(specs.every(spec=>JSON.stringify(spec)===JSON.stringify(specs[0])),selector);
    }
  }
  await checkNavMetrics();
  assert.deepEqual(await primary.getByRole('button').allInnerTexts(), ['新对话','数字人技能','企业知识库','我的数字人','做任务']);
  assert.equal(await features.getByRole('button').last().innerText(), '下载');
  assert.equal(await features.getByRole('button', {name:'做任务',exact:true}).count(), 0);
  const home = await currentProjectId();
  assert.match(home, /^PDEFAULT-/);
  // Reopen a v271 default project saved before the history expert existed.
  await page.evaluate(async () => {
    const {agentWorkData}=await import('/src/pinia/agentWork.ts');
    const work=agentWorkData();
    work.currentProject.skillIds=work.currentProject.skillIds.filter(id=>id!=='history-business-quality');
    work.persistWorkspace();
  });
  await page.reload({waitUntil:'domcontentloaded'});
  await project.waitFor();
  assert.equal(await currentProjectId(),home);
  assert.equal(await page.locator('.project-switcher .el-select__placeholder').innerText(), '默认项目');
  await page.getByRole('heading', {name:'新对话', exact:true}).waitFor();
  assert.equal(await page.getByRole('navigation', {name:'数字人功能'}).getByRole('button', {name:'智能体工作台'}).count(), 0);
  assert.equal(await recent.count(), 5);
  await action('数字人技能').click();
  await action('召唤 历史业务质量分析专家').waitFor();
  await action('连接 TMS同步员工').click();
  await page.getByRole('dialog').waitFor();
  await page.getByPlaceholder('请输入 TMS 系统登录地址').waitFor();
  await page.getByRole('dialog').getByRole('button',{name:'取消',exact:true}).click();
  await page.locator('main').getByRole('button',{name:'取消',exact:true}).click();
  await page.waitForURL(/\/skills$/);
  await action('召唤 车辆定位查询').click();
  await input.waitFor();
  assert.match(await input.inputValue(), /车牌号/);
  assert(await input.evaluate(el => el === document.activeElement));
  assert.equal(await page.locator('#project-task-card').count(), 0);
  assert.equal(new URL(page.url()).search, '');
  const summonedPrompt = await input.inputValue();
  await action('做任务').click();
  await action('返回项目对话').click();
  await input.waitFor();
  assert.equal(await input.inputValue(), summonedPrompt);
  assert.equal(await recent.count(), 5);
  await input.fill('请帮我核对这笔运输业务');
  await input.press('Enter');
  await action('请帮我核对这笔运输业务').waitFor();
  await input.fill('默认项目的未发追问');
  for (const suffix of ['?view=chat', '']) {
    await page.goto(base + '/index/agent' + suffix);
    await page.getByRole('heading', {name:'请帮我核对这笔运输业务', exact:true}).waitFor();
    assert.equal(await input.inputValue(), '默认项目的未发追问');
    assert.equal(await page.locator('#project-task-card').count(), 0);
  }
  await selectProject('P001');
  await page.getByText('暂无对话', {exact:true}).waitFor();
  assert.equal(await input.inputValue(), '');
  await input.fill('华东项目未发的草稿');
  await selectProject(home);
  await page.waitForFunction(() => document.querySelector('main textarea')?.value === '默认项目的未发追问');
  await page.reload();
  await input.waitFor();
  assert.equal(await currentProjectId(), home);
  assert.equal(await input.inputValue(), '默认项目的未发追问');
  assert.equal(await page.evaluate(async()=>{const {agentWorkData}=await import('/src/pinia/agentWork.ts');return agentWorkData().projects.filter(p=>p.name==='默认项目').length;}), 1);
  // Add enough real conversations through the UI to exercise two pages of history.
  for (let i=0; i<11; i++) {
    await action('新对话').click();
    await input.fill('核查记录 ' + i);
    await input.press('Enter');
    await action('核查记录 ' + i).waitFor();
  }
  assert.equal(await recent.count(), 5);
  await action('更多...').click();
  assert.equal(await recent.count(), 15);
  await action('更多...').click();
  assert.equal(await recent.count(), 18);
  await action('收起').click();
  assert.equal(await recent.count(), 5);
  await selectProject('P001');
  assert.equal(await input.inputValue(), '华东项目未发的草稿');
  await action('数字人功能').click();
  assert.equal(await action('运单列表').count(), 0);
  await primary.getByRole('button', {name:'做任务'}).click();
  await page.waitForURL(/daily-tasks/);
  assert.equal(await action('做任务').getAttribute('aria-current'), 'page');
  await action('数字人功能').click();
  await features.getByRole('button',{name:'下载',exact:true}).click();
  await page.waitForURL(/downloads/);
  await action('运单列表').click();
  await page.waitForURL(/orders/);
  await action('企业知识库').click();
  await page.waitForURL(/knowledge/);
  await page.getByRole('heading',{name:'企业知识库',exact:true}).waitFor();
  await action('当前用户 workspace-check-a').click();
  await action('退出登录').click();
  await page.waitForURL(/login/);
  await login('workspace-check-b');
  assert.notEqual(await currentProjectId(), home);
  assert.equal(await action('核查记录 10').count(), 0);
  await action('历史车辆位置轨迹').click();
  await page.getByText('晋C00557D',{exact:true}).waitFor();
  const owners=await page.evaluate(async()=>{
    const {useHistoryQuality}=await import('/src/pinia/historyQuality.ts');
    return useHistoryQuality().tasks.map(t=>t.projectId);
  });
  assert.deepEqual(owners,[await currentProjectId()]);
  await action('通过对话查询').click();
  await input.waitFor();
  await page.setViewportSize({width:390,height:844});
  await action('打开导航').click();
  await page.locator('#project-navigation .nav-primary').first().waitFor();
  await checkNavMetrics();
  await action('数字人技能').click();
  await page.getByRole('heading', {name:'数字人技能'}).waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log('PASS: first login, project isolation, summon without sending, drafts, reload, 5/10 paging, business navigation, separate accounts, mobile.');
} finally {
  await browser.close();
}
