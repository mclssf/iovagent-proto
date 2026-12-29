import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { createServer } from 'vite';

// Use Vite's existing TS transform so the checks exercise the browser domain modules.
const vite = await createServer({
  configFile: false, cacheDir: 'node_modules/.vite-solid-waste-test',
  resolve: { alias: { '@': process.cwd() + '/src' } },
  optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, watch: null },
});
after(() => vite.close());
const load = name => vite.ssrLoadModule('/src/views/AgentWork/waste/' + name + '.ts');
const { makeManifest, balance, countReceipts, periods, day, minute } = await load('records');
const { initialPlaces, investigate, defaultRules, notify } = await load('risk');
const { wasteAnswer } = await load('answers');
const { wasteSkills } = await load('workflows');
const now = Date.parse('2026-12-18T13:20:00+08:00');
const config = { waste: defaultRules, parking: { thresholdMinutes: 30 }, assessments: { parking: { enabled:true, radiusMeters:500, filterRule:'' } } };

test('daily and weekly totals agree on every weekday, including the shared Sunday', () => {
  for (let d = 0; d < 7; d++) {
    const at = now + d * day;
    const { trips, receipts } = makeManifest('plant', at);
    const { lastWeek, monday, yesterday, today } = periods(at);
    assert.equal(new Set(trips.map(t=>t.id)).size, trips.length);
    const weekly = trips.filter(t=>t.depart>=lastWeek && t.depart<monday);
    assert.equal(weekly.length, 120);
    assert.equal(weekly.reduce((sum,t)=>sum+t.weight,0), 3600);
    assert.equal(weekly.filter(t=>t.acceptance==='已签收').length, 116);
    const signed = trips.filter(t=>t.depart>=yesterday && t.depart<today && t.acceptance==='已签收');
    assert.equal(signed.length, 30);
    assert.equal(signed.filter(t=>balance(t).gap !== null).length, 28);
    assert.equal(signed.filter(t=>balance(t).over).length, 2);
    const t = signed.find(t=>t.id==='GF-016');
    assert.equal(balance(t).gap,1.28);
    assert.equal(balance({...t, received:31.68}).over,false);
    const due = receipts.filter(r=>r.due>=today && r.due<=at);
    assert.deepEqual(countReceipts(due), { 成功:88, 未传:3, 待回执:3, 失败:2, rate:'91.67%' });
    due.find(r=>r.attempts.length===3).attempts.push({ status:'成功',at,reason:'' });
    assert.equal(countReceipts(due).rate,'92.71%');
  }
});

test('parking evidence, duplicate events and cross-day stops', () => {
  const { trips } = makeManifest('plant',now);
  const places = initialPlaces();
  const found = investigate([...trips,trips[0]], places, {},config,now);
  assert.equal(found.filter(f=>f.site==='南线 03 号点').length,7);
  assert.deepEqual(trips.slice(0,5).map(t=>found.find(f=>f.trip===t).status),['优先核查','优先核查','合理停靠','资料待核','观察中']);
  const first = trips[0];
  const later = Date.parse('2026-12-19T00:10:00+08:00');
  const overnight = {...first,stop:{...first.stop,occurredAt:later-42*minute}};
  places[0].permit={material:first.material,since:now,until:'2026-12-17',purpose:'等卸'};
  const review = investigate([...trips.slice(1),overnight],places,{},config,later).find(f=>f.trip===overnight);
  assert.equal(review.status,'优先核查');
  places[0].permit.until='2026-12-20';
  assert.equal(investigate([overnight],places,{},config,later)[0].status,'资料待核');
  assert.equal(investigate([{...overnight,deviation:0}],places,{},config,later)[0].status,'合理停靠');
});

test('missing duty contact, one escalation and no notifications after closure', () => {
  const review = {order:'GF-017',notices:[]};
  const missing = {...config,waste:{...defaultRules,duty:''}};
  notify(review,missing,now,'当班运营');
  assert.equal(review.notices[0].reason,'未配置联系人');
  for (let i=0;i<3;i++) notify(review,config,now,'值班主管');
  assert.equal(review.notices.length,2);
  review.closed=now;
  notify(review,config,now,'当班运营',true);
  assert.equal(review.notices.length,2);
});

test('four editable prompts, scoped follow-up, no data and pending receipts', () => {
  const { trips,receipts } = makeManifest('plant',now);
  const state = {trips,receipts,now,places:initialPlaces(),rules:defaultRules,byId:new Map(trips.map(t=>[t.id,t])),findings:new Map(),reviews:{}};
  const messages = wasteSkills.map(s=>wasteAnswer(s.prompt,state));
  assert.deepEqual(messages.map(m=>m.message.wasteQuery.kind),['risk','balance','upload','week']);
  assert.equal(messages[3].report.sheets.逐车明细.length,120);
  assert.match(wasteAnswer('只看粉煤灰',state,messages[3].message.wasteQuery).message.result,/2124.00/);
  assert.match(wasteAnswer('给我缺单明细',state,messages[1].message.wasteQuery).message.result,/GF-053/);
  assert.equal(wasteAnswer('只看粉煤灰',state),undefined);
  assert.match(wasteAnswer('环保平台还有哪些没传上去',{...state,receipts:[]}).message.result,/无应传项/);
  assert.equal(countReceipts([{attempts:[{status:'待回执'}]}]).成功,0);
  assert.equal(wasteAnswer('上周灰渣运了多少',{...state,trips:[],receipts:[]}).report,undefined);
});
