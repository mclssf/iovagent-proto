import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
try {
  const page = await browser.newPage();
  const errors = [], calls = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/company-vehicle', async route => {
    calls.push(route.request().postDataJSON());
    await route.fulfill({ json: { points: [], error: '查询无数据', queriedAt: new Date().toISOString() } });
  });
  await page.goto((process.env.APP_URL || 'http://127.0.0.1:4631') + '/index/agent');
  await page.getByPlaceholder('发消息...').waitFor();
  const result = await page.evaluate(async () => {
    const { useVehicleQueryArchive } = await import('/src/pinia/vehicleQueryArchive.ts');
    const { useHistoryQuality } = await import('/src/pinia/historyQuality.ts');
    const { agentWorkData } = await import('/src/pinia/agentWork.ts');
    const a = useVehicleQueryArchive(), h = useHistoryQuality(), w = agentWorkData();
    const targets = () => ['苏NDJ623','皖KR3580'].map((plate, i) => ({ vehicle: { id: 'test-'+i, plate, start: '2026-12-09 10:00:00', end: '2026-12-10 11:00:00', points: [], taskId: '', projectId: w.currentProjectId, row: i+2, source: '测试表格' } }));
    const common = { projectId: w.currentProjectId, status: 'completed', source: '测试', completedAt: Date.now() };
    const locations = a.addBatch({ ...common, type: '车辆定位查询', targets: targets() });
    const tracks = a.addBatch({ ...common, type: '车辆轨迹查询', targets: targets() });
    h.pending = { projectId: w.currentProjectId, issues: [], records: targets().map(t => ({ ...t.vehicle, start: '2025-12-09 10:00:00', end: '2025-12-10 11:00:00', plateColor: '黄色' })) };
    const imported = h.importRecords('merge');
    const ids = [...locations, ...tracks, ...imported.tasks];
    return { locationSizes: locations.map(r => r.targets.length), trackSizes: tracks.map(r => r.targets.length), historySizes: imported.tasks.map(r => r.vehicleIds.length), numbers: ids.map(r => a.numberFor(r.id, r.projectId)) };
  });
  assert.deepEqual(result.locationSizes, [2]);
  assert.deepEqual(result.trackSizes, [1,1]);
  assert.deepEqual(result.historySizes, [1,1]);
  assert.equal(new Set(result.numbers).size, 5);
  const serials = result.numbers.map(n => Number(n.slice(2)));
  assert.deepEqual(serials, Array.from({length:5}, (_,i) => serials[0]+i));
  await page.getByRole('button', {name:'历史车辆位置轨迹',exact:true}).click();
  await page.locator('tbody tr').first().waitFor();
  assert.equal(await page.locator('tbody tr').count(), 6);
  assert.deepEqual(await page.locator('.summary-item strong').allTextContents(), ['2','4','6']);
  assert.equal(await page.getByRole('button', {name:'轨迹存证',exact:true}).count(), 0);
  assert.equal(calls.length, 2);
  await page.reload();
  await page.locator('.summary-item strong').first().waitFor();
  assert.equal(await page.locator('tbody tr').count(), 6);
  assert.equal(calls.length, 2);
  assert.deepEqual(errors, []);
  console.log('PASS multi-location one task; multi-track/history one task per vehicle; shared sequential RW numbers; 2/4/6 metrics; persistence without duplicate requests.');
} finally { await browser.close(); }
