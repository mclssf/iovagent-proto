import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom' });
try {
  const { createPlan, promptGroups, missingFieldNotice, library } = await vite.ssrLoadModule('/src/views/DigitalHumans/metricReview.ts');
  const { generateBoard, reviseBoard } = await vite.ssrLoadModule('/src/views/DigitalHumans/reportGenerator.ts');
  const { waybill_query, normalizedReportDate, reportHours } = await vite.ssrLoadModule('/src/views/DigitalHumans/waybillData.ts');
  const { makePreviewWaybills } = await vite.ssrLoadModule('/src/views/DigitalHumans/waybillPreviewData.ts');
  const { readWaybillFiles } = await vite.ssrLoadModule('/src/views/AgentWork/projectWaybillSource.ts');
  const templates = promptGroups.flatMap(g => g.cards);
  assert.deepEqual(library.map(m => m.id), Array.from({length:31}, (_, i) => 'T' + String(i + 1).padStart(2, '0')));
  for (const { name, text } of templates) {
    const board = generateBoard(text, 'project-a', name, 0, text);
    assert.equal(board.name, name);
    assert.equal(board.format, '报表及运单列表');
    assert.ok(board.fields.includes('运单号'));
    assert.ok(board.requirements.every(m => m.code <= 31), name);
    assert.doesNotMatch(text, /每周运单数|每月运单数|每年运单数|趋势|同比|环比|。。/);
  }

  for (const today of ['2026-01-01', '2026-12-07', '2026-12-29']) {
    const preview = makePreviewWaybills(today);
    assert.deepEqual(preview, makePreviewWaybills(today));
    assert.ok(preview.length > 10);
    assert.equal(new Set(preview.map(r => r.id)).size, preview.length);
    assert.ok(preview.every(r => r.id.startsWith('WB-P') && r.date <= today));
    assert.deepEqual(new Set(preview.map(r => r.status)), new Set(['在途', '待发车', '装货中', '已到达', '已完成']));
    assert.deepEqual(new Set(preview.map(r => r.risk)), new Set(['高风险', '低风险', '无风险']));
    for (const card of templates) {
      const data = waybill_query(preview, { page: 2 }, card.codes);
      assert.equal(data.total, preview.length);
      assert.equal(data.rows.length, 10);
      assert.equal(data.rows[0].id, preview[10].id);
      assert.ok(data.metrics.every(m => m.bars?.some(b => b.value > 0) || Number.isFinite(m.value)), card.name);
    }
  }
  assert.deepEqual(makePreviewWaybills('2026-02-31'), []);
  const board = createPlan(templates[2].text, 'project-a', templates[2].name);
  const withMetric = reviseBoard('请添加T15', 'project-a', board);
  assert.deepEqual(withMetric.requirements.map(m => m.code), [...board.requirements.map(m => m.code), 15]);
  const emptySlot = { ...board, requirements: [board.requirements[0]] };
  for (const metric of library.slice(1)) {
    const added = reviseBoard('增加指标：' + metric.name, 'project-a', emptySlot);
    assert.deepEqual(added.requirements.map(m => m.name), ['运单总数', metric.name]);
    const removed = reviseBoard('去除指标：' + metric.name, 'project-a', added);
    assert.deepEqual(removed.requirements, emptySlot.requirements);
    assert.deepEqual(removed.fields, emptySlot.fields);
    assert.deepEqual(removed.scope, emptySlot.scope);
    assert.deepEqual(removed.appearance, emptySlot.appearance);
    assert.equal(removed.format, emptySlot.format);
  }
  const amended = reviseBoard('增加指标：T27、平均每单运输时长', 'project-a', board);
  assert.deepEqual(amended.requirements.map(m => m.code).slice(-2), [27,28]);
  assert.deepEqual(reviseBoard('把平均每单运输时长从看板里去掉', 'project-a', amended).requirements.map(m => m.code),
    amended.requirements.map(m => m.code).filter(code => code !== 28));
  assert.deepEqual(reviseBoard('删除指标：平均每单运输时长、运输总时长', 'project-a', amended).requirements, board.requirements);
  assert.deepEqual(reviseBoard('删除运单总数并增加T28', 'project-a', emptySlot).requirements.map(m => m.code), [28]);
  const mixed = reviseBoard('增加T28，去除T19，样式改为汇报科技大屏', 'project-a', board);
  assert(mixed.appearance.presentation && mixed.requirements.some(m => m.code === 28) && !mixed.requirements.some(m => m.code === 19));
  assert.throws(() => reviseBoard('去除指标：T01', 'project-a', emptySlot), { message: '请至少保留一项指标。' });
  assert.throws(() => reviseBoard('去掉每月运单数', 'project-a', emptySlot), { message: missingFieldNotice });
  assert.throws(() => reviseBoard('增加T28，删除不存在的指标', 'project-a', emptySlot), { message: missingFieldNotice });
  assert.deepEqual(emptySlot.requirements.map(m => m.code), [1]);
  const style = await reviseBoard('样式改为汇报科技大屏，列表放在上面，用分类柱状图', 'project-a', withMetric);
  assert.equal(style.appearance.presentation, true);
  assert.equal(style.appearance.dark, true);
  assert.equal(style.appearance.listFirst, true);
  assert.equal(style.appearance.distribution, '柱状图');
  assert.deepEqual(style.requirements, withMetric.requirements);
  assert.deepEqual(style.scope, withMetric.scope);
  assert.deepEqual(style.fields, withMetric.fields);
  const light = await reviseBoard('改成简约白色背景，图表单列', 'project-a', style);
  assert.equal(light.appearance.dark, false);
  assert.equal(light.appearance.columns, 1);
  assert.equal(light.appearance.presentation, false);
  assert.throws(() => reviseBoard('添加承运商发货占比指标', 'project-a', board), { message: missingFieldNotice });
  assert.throws(() => generateBoard('生成运单报表，展示运单总数、承运商发货占比', 'project-a', '报表', 0, ''), { message: missingFieldNotice });
  const defaultBoard = generateBoard('', 'project-a', '运营报表', 0, '');
  assert.deepEqual(defaultBoard.requirements.map(m => m.code), templates[0].codes);
  for (const query of ['T32','T33','T34','近12月每月运单数','运量走势','同比增长率','环比变化']) {
    assert.throws(() => generateBoard('帮我生成运单看板，展示运单总数、' + query, 'project-a', '运营报表', 0, ''), { message: missingFieldNotice });
    assert.throws(() => reviseBoard('增加' + query, 'project-a', board), { message: missingFieldNotice });
  }

  const [row] = await readWaybillFiles([new File(['订单号,发运时间,发货企业,收货企业,风险状态\nA01,2026/12/2,甲仓,乙仓,高风险\nA01,2026/12/3,甲仓,乙仓,低风险'], 'waybills.csv')]);
  assert.equal(row.id, 'A01');
  assert.equal(row.risk, '低风险');
  assert.equal(row.factory, '甲仓');
  assert.equal(normalizedReportDate(row.startTime), '2026-12-03');
  assert.equal(normalizedReportDate('2026-02-31'), '');
  assert.equal(reportHours('167小时59分钟'), 167 + 59 / 60);
  assert.equal(reportHours('3.5'), 3.5);
  assert(Number.isNaN(reportHours('—')));
  assert.deepEqual(waybill_query(makePreviewWaybills('2026-12-29'), {}, [32, 33, 34]).metrics, []);
  console.log('V290: active metrics, template prompts, direct edits, chart styles, and CSV import passed.');
} finally { await vite.close(); }
