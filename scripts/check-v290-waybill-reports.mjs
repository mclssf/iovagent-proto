import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const moduleName = process.env.PLAYWRIGHT_MODULE || 'playwright';
const { chromium } = await import(/^[a-z]:[\\/]/i.test(moduleName) ? pathToFileURL(moduleName).href : moduleName);
const server = await createServer({
  cacheDir: 'node_modules/.vite-v290-test',
  server: { host: '127.0.0.1', port: 5818 },
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
  const root = server.resolvedUrls.local[0].replace(/\/$/, '');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const calls = [];
  await context.route(url => url.origin !== root && ['https:', 'http:'].includes(url.protocol), route => route.fulfill({ status: 204 }));
  // Fail if the browser attempts model-based generation; no API fixtures serve results.
  context.on('request', request => {
    if (/waybill-plan|dashscope/i.test(request.url())) calls.push(request.url());
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  context.on('weberror', e => errors.push(e.error().message));
  context.on('console', m => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()); });
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const capture = async (name, target = page) => {
    if (process.env.REPORT_SCREENSHOTS) await target.screenshot({ path: join(process.env.REPORT_SCREENSHOTS, name + '.png'), animations: 'disabled' });
  };
  const report = page.locator('.dh-canvas .wb');
  const switchProject = async label => {
    await page.getByRole('combobox', { name: '切换项目' }).locator('xpath=ancestor::div[contains(@class,"el-select__wrapper")]').click();
    await page.getByRole('option', { name: new RegExp(label) }).click();
  };
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());

  await page.goto(root + '/index/agent', { waitUntil: 'domcontentloaded' });
  const fileChooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /导入运单/ }).click();
  await (await fileChooser).setFiles({ name: '运单.csv', mimeType: 'text/csv', buffer: Buffer.from(
    `运单号,车牌号,运单开始时间,运单状态,起始地企业,目的地企业,风险状态,监控时长\nCHECK-001,鲁B12345,${date},在途,甲仓,乙仓,低风险,3小时30分钟\nCHECK-002,鲁B12346,${date},已完成,甲仓,丙仓,无风险,5小时20分钟`,
  ) });
  const importDialog = page.getByRole('dialog', { name: '保存运单到项目' });
  await importDialog.getByText('识别 2 条运单').waitFor();
  await importDialog.getByLabel('项目名称').fill('报表验证项目');
  await button(importDialog, '创建并导入').click();
  await importDialog.waitFor({ state: 'hidden' }).catch(async error => {
    const details = await page.locator('.el-message').allTextContents();
    if (details.length) throw Error(details.join(' · '), { cause: error });
    throw error;
  });
  await switchProject('报表验证项目');

  await page.goto(root + '/index/my-humans?create=1', { waitUntil: 'domcontentloaded' });
  await page.locator('.gallery .mini-ring').first().waitFor();
  const gallery = page.locator('.gallery');
  const covers = gallery.locator('.cover');
  assert.equal(await covers.count(), 4);
  const summary = covers.filter({ hasText: '运单汇总分析看板' });
  const shipping = covers.filter({ hasText: '发货情况看板' });
  assert.equal(await summary.locator('.mini-legend li').count(), 5);
  assert.equal(await gallery.getByText('样例数据，非真实业务数据', { exact: true }).count(), 4);
  assert.equal(await gallery.getByText(/每周运单数|每月运单数|每年运单数|同比|环比/).count(), 0);
  await capture('current-gallery-a', gallery);
  assert(await shipping.locator('.mini-rank-row b').count() > 0);
  assert(await covers.filter({ hasText: '异常事件看板' }).locator('.mini-columns b').count() > 0);
  const checkDetailCovers = async () => {
    assert(await covers.evaluateAll(cards => cards.every(card => {
      const screen = card.querySelector('.screen');
      const table = screen.querySelector('.cover-detail table');
      const firstRow = table.tBodies[0].rows[0];
      const contained = [...screen.querySelectorAll('.mini-donut')].every(donut =>
        donut.getBoundingClientRect().bottom <= donut.closest('.mini-ring').getBoundingClientRect().bottom + 1);
      return contained && screen.getAttribute('aria-hidden') === 'true' && !screen.querySelector('button,input,select,a') &&
        table.tHead.rows[0].cells[0].textContent === '运单号' && table.tBodies[0].rows.length === 2 &&
        firstRow.cells[0].textContent.includes('WB-P') &&
        firstRow.getBoundingClientRect().bottom <= card.getBoundingClientRect().bottom;
    })), 'Every thumbnail should show the detail table header and at least one complete waybill row');
  };
  await checkDetailCovers();
  await button(page, '车辆承运与线路分析').click();
  assert.equal(await gallery.locator('article').filter({ hasText: '车辆入网看板' }).locator('.mini-ring').count(), 2);
  assert.equal(await gallery.locator('article').filter({ hasText: '收货情况看板' }).locator('.mini-rank').count(), 1);
  assert(await gallery.locator('article').filter({ hasText: '线路运输看板' }).locator('.mini-rank').count() > 0);
  await capture('current-gallery-b', gallery);
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await gallery.evaluate(el => [...el.querySelectorAll('.cover')].every(card => card.scrollWidth <= card.clientWidth)));
  await checkDetailCovers();
  await page.setViewportSize({ width: 1440, height: 900 });
  await button(page, '在途总览与风险监控').click();
  await button(page, '显示操作：发货情况看板').click();
  await button(page, '预览发货情况看板').click();
  const dialog = page.getByRole('dialog', { name: '发货情况看板' });
  await dialog.getByText('样例数据，非真实业务数据', { exact: true }).waitFor();
  assert.equal(await dialog.getByText('CHECK-001', { exact: true }).count(), 0);
  assert.equal(await dialog.getByText(/^WB-P/).count(), 10);
  await capture('current-template', dialog);
  await button(dialog, '生成同款').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.match(await page.getByLabel('页面需求').inputValue(), /起始地企业/);
  await capture('current-prefill');
  await button(page, '开始生成').click();
  await report.getByText('CHECK-002', { exact: true }).waitFor();

  const send = async (input, message) => {
    const box = page.getByLabel('页面调整要求');
    await box.fill(input);
    await box.press('Enter');
    await page.locator('.dh-design-log .dh-bubble:not(.mine)').last().getByText(message, { exact: true }).waitFor();
  };
  await capture('current-created');
  if (process.env.REPORT_SCREENSHOTS) {
    const divider = page.getByRole('separator', { name: '调整编排与预览宽度' });
    await divider.focus();
    for (let step = 0; step < 5; step++) await divider.press('ArrowLeft');
    await capture('current-divider');
    await divider.press('Enter');
    await button(report, '指标说明').click();
    const guide = page.getByRole('dialog', { name: '指标说明' });
    await capture('current-guide', guide);
    await page.keyboard.press('Escape');
    await guide.waitFor({ state: 'hidden' });
  }
  await send('请增加T27', '已更新预览。');
  await report.getByText('车辆运输总时长', { exact: false }).waitFor();
  await capture('current-add');
  await send('样式改为汇报科技大屏，用分类柱状图', '样式修改成功，已更新预览。');

  assert(await report.evaluate(el => el.classList.contains('screen') && el.classList.contains('dark')));
  await capture('current-style');
  await send('请增加每月运单数', '暂不支持该指标，如需添加请联系大卡数字人团队。');
  await send('添加承运商发货占比指标', '暂不支持该指标，如需添加请联系大卡数字人团队。');
  assert.equal(await page.getByText(/请确认是否添加|我建议这样设置看板|样例数据|非真实业务数据|指标库|34 项运单指标/).count(), 0);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await report.getByText('CHECK-002', { exact: true }).waitFor();
  assert(await report.evaluate(el => el.classList.contains('screen')));

  const popupPromise = page.waitForEvent('popup');
  await button(page, '新窗口预览').click();
  const popup = await popupPromise;
  await popup.getByText('CHECK-002', { exact: true }).waitFor();
  await capture('current-popup', popup);
  await popup.setViewportSize({ width: 390, height: 844 });
  assert(await popup.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await popup.close();

  await page.goto(root + '/index/agent', { waitUntil: 'domcontentloaded' });
  await switchProject('默认项目');
  await page.goto(root + '/index/my-humans?create=1', { waitUntil: 'domcontentloaded' });
  if (process.env.REPORT_SCREENSHOTS) {
    await button(page, '开始生成').click();
    await page.getByText('请输入应用名称', { exact: true }).first().waitFor();
    await capture('current-blank-name');
  }
  await button(page, '显示操作：运单汇总分析看板').click();
  await button(page, '预览运单汇总分析看板').click();
  const template = page.getByRole('dialog', { name: '运单汇总分析看板' });
  await template.getByText('样例数据，非真实业务数据', { exact: true }).waitFor();
  const previewRows = template.locator('tbody tr');
  assert.equal(await previewRows.count(), 10);
  const firstPage = await previewRows.allTextContents();
  assert(firstPage.every(row => row.startsWith('WB-P')));
  await button(template, '下一页').click();
  assert.notDeepEqual(await previewRows.allTextContents(), firstPage);
  await template.getByLabel('运单状态').selectOption('在途');
  assert((await previewRows.allTextContents()).every(row => row.includes('在途')));
  await button(template, '重置').click();
  assert.deepEqual(await previewRows.allTextContents(), firstPage);
  assert.equal(await template.getByText('CHECK-002', { exact: true }).count(), 0);
  assert.equal(await template.getByText(/数据截至|每月运单数/).count(), 0);
  await button(template, '生成同款').click();
  await button(page, '开始生成').click();
  await report.getByText('当前项目暂无运单', { exact: true }).waitFor();
  const noSample = async board => assert.equal(await board.getByText(/^WB-P|数据截至|样例数据|非真实业务数据|每周运单数|每月运单数|每年运单数/).count(), 0);
  await noSample(report);
  const checkLocalBoard = async board => {
    await board.getByText('DEFAULT-REAL-001', { exact: true }).waitFor();
    await board.getByText('运单明细 · 1 单', { exact: true }).waitFor();
    await noSample(board);
  };
  const editUrl = page.url();
  await page.evaluate(async date => {
    const { agentWorkData } = await import('/src/pinia/agentWork.ts');
    const { workspaceUser } = await import('/src/views/AgentWork/projectWorkspace.ts');
    const { readWaybillFiles, saveImportedWaybills } = await import('/src/views/AgentWork/projectWaybillSource.ts');
    const rows = await readWaybillFiles([new File([`运单号,车牌号,运单开始时间,运单状态,风险状态,监听状态,监控时长\nDEFAULT-REAL-001,苏E43210,${date},已完成,无风险,未监听,6`], 'waybill.csv')]);
    await saveImportedWaybills(workspaceUser(), agentWorkData().defaultProjectId, rows);
  }, date);
  await send('样式改为汇报科技大屏', '样式修改成功，已更新预览。');
  await report.getByText('当前项目暂无运单', { exact: true }).waitFor();
  await noSample(report);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await checkLocalBoard(report);
  await send('增加指标：车辆运输总时长、平均每单运输时长', '已更新预览。');
  await report.getByText('平均每单运输时长', { exact: false }).waitFor();
  await capture('current-before-remove');
  await send('去除指标：平均每单运输时长', '已更新预览。');
  await report.getByText('平均每单运输时长', { exact: false }).waitFor({ state: 'hidden' });
  await report.getByText('车辆运输总时长', { exact: false }).waitFor();
  await capture('current-after-remove');
  await send('增加每周运单数', '暂不支持该指标，如需添加请联系大卡数字人团队。');
  await send('列表放在上面', '样式修改成功，已更新预览。');
  await button(page, '保存').click();
  await page.getByText('草稿已保存', { exact: true }).waitFor();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await checkLocalBoard(report);
  assert.equal(await report.getByText('平均每单运输时长', { exact: false }).count(), 0);
  await report.getByText('车辆运输总时长', { exact: false }).waitFor();

  const defaultPopupPromise = page.waitForEvent('popup');
  await button(page, '新窗口预览').click();
  const defaultPopup = await defaultPopupPromise;
  await checkLocalBoard(defaultPopup.locator('.wb'));
  await defaultPopup.close();

  const entry = page.locator('#project-features button').filter({ hasText: '运单汇总分析看板' });
  const showFeatures = async () => {
    const group = button(page, '数字人功能');
    if (await group.getAttribute('aria-expanded') === 'false') await group.click();
  };
  await page.goto(root + '/index/agent', { waitUntil: 'domcontentloaded' });
  await showFeatures();
  assert.equal(await entry.count(), 0);
  await page.goto(editUrl, { waitUntil: 'domcontentloaded' });
  await button(page, '提交审核').click();
  await page.getByText('应用审核中，仅供预览', { exact: true }).waitFor();
  await checkLocalBoard(report);
  await page.goto(root + '/index/agent', { waitUntil: 'domcontentloaded' });
  await showFeatures();
  await entry.getByText('预览', { exact: true }).waitFor();
  await entry.click();
  await checkLocalBoard(page.locator('.wb'));
  await capture('current-user');
  await page.getByText('应用审核中，仅供预览', { exact: true }).waitFor();

  await page.goto(root + '/agent-ops', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /数字人发布审核/ }).click();
  const review = page.locator('.dh-review tbody tr').filter({ hasText: '运单汇总分析看板' });
  assert.equal(await page.locator('.dh-review th').getByText('更新时间', { exact: true }).count(), 0);
  await review.getByText('待审核', { exact: true }).waitFor();
  await button(review, '审核').click();
  const reviewDialog = page.getByRole('dialog', { name: '发布审核' });
  await checkLocalBoard(reviewDialog.locator('.wb'));
  await capture('current-review', reviewDialog);
  await button(reviewDialog, '审核通过').click();
  await review.getByText('待发布', { exact: true }).waitFor();
  await button(review, '发布').click();
  await button(page.getByRole('dialog', { name: '管理正式版' }), '确认').click();
  await review.getByText('已发布', { exact: true }).waitFor();

  await page.goto(root + '/index/agent', { waitUntil: 'domcontentloaded' });
  await showFeatures();
  await entry.click();
  await page.waitForURL('**/index/digital-human/*');
  await checkLocalBoard(page.locator('.wb'));
  assert.equal(await entry.getByText('预览', { exact: true }).count(), 0);
  assert.equal(await page.getByText('应用审核中，仅供预览', { exact: true }).count(), 0);
  assert(await page.evaluate(() => !Object.values(localStorage).some(value => value.includes('WB-P00'))));

  await page.goto(root + '/index/my-humans?create=1', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('应用名称').fill('自定义月度运量');
  await page.getByLabel('页面需求').fill('帮我生成运单看板，展示运单总数、近12月每月运单数');
  await button(page, '开始生成').click();
  await page.getByText('暂不支持该指标，如需添加请联系大卡数字人团队。', { exact: true }).waitFor();
  assert.deepEqual(calls, []);
  await page.goto(root + '/index/my-humans', { waitUntil: 'domcontentloaded' });
  const humanTable = page.locator('.dh-studio table');
  await humanTable.waitFor();
  assert.equal(await humanTable.getByText('更新时间', { exact: true }).count(), 0);
  await capture('current-studio');
  await page.goto(root + '/agent-ops', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /数字人发布审核/ }).waitFor();
  assert.deepEqual(errors, []);
  console.log('V290 browser flow passed: template, project isolation, one snapshot per entry, empty state, edits, new window, review, release, and console.');
} finally {
  await browser?.close();
  await server.close();
}
