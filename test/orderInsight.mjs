import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createPinia, setActivePinia } from 'pinia';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false, cacheDir: 'node_modules/.vite-order-insight-test',
  resolve: { alias: { '@': process.cwd() + '/src' } },
  optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, watch: null },
});
after(() => vite.close());
const load = name => vite.ssrLoadModule('/src/views/AgentWork/insight/' + name + '.ts');
const { assess, explain } = await load('assessment');
const { sampleOrder } = await load('sample');
const { service, progress } = await load('service');
const { useInsight } = await load('useInsight');
const { useRiskLibrary } = await vite.ssrLoadModule('/src/pinia/riskLibrary.ts');
const { plantStops, stopsAt } = await load('parking');
const { applyUpdate } = await vite.ssrLoadModule('/src/pinia/orderInsight.ts');
const now = Date.parse('2026-12-22T10:30:00+08:00');
const order = sampleOrder(now);
const scope = { tenant:'test', project:'plant', order:order.id };
const read = () => service.read({ scope, order, now, archived:true, events:[], coordinates:{} });
const run = () => ({ scope, context:read(), rules:read().rules, analysisId:'a', version:1,
  stage:0, status:'分析中', started:0, findings:[], reviews:[], exchanges:[] });

test('rule dialogue waits for confirmation, preserves amendments and does not rerun on questions', async () => {
  setActivePinia(createPinia());
  const ai = useInsight(() => ({ scope, order, now, archived:true, events:[], coordinates:{} }));
  await ai.send('帮我排查临水停车');
  await ai.send('只看水岸，停车至少二十分钟');
  await ai.send('距离改成 80 米');
  await ai.send('为什么不用 100 米？');
  await ai.send('停车改成 0 分钟');
  assert.equal(ai.session.runs.length, 0);
  assert.deepEqual(ai.plan.rules, { scene:'固废运输', area:'仅水岸', minutes:20, meters:80 });
  await ai.send('按这个规则查');
  assert.equal(ai.plan, undefined);
  const first = ai.run;
  assert.equal(first.dialogue.length, 11);
  applyUpdate(first, progress(first, first.started + 7000));
  await ai.send('第 3 处为什么不能判断？');
  assert.match(first.exchanges.at(-1).reply,/37 分钟/);
  await ai.send('第一处为什么停了 26 分钟就要查？');
  assert.match(first.exchanges.at(-1).reply,/20 分钟/);
  await ai.send('只看长时间停车');
  assert.deepEqual(ai.rows.map(f=>f.event.number), [1,4]);
  assert.equal(ai.session.runs.length, 1);
  await ai.send('停车改成半小时');
  await ai.send('先不查');
  assert.equal(first.exchanges.at(-1).question, '先不查');
  assert.equal(ai.plan, undefined);
  await ai.send('停车改成半小时');
  await ai.send('确认');
  assert.equal(ai.run.version,2);
  assert.equal(ai.run.rules.minutes,30);
  assert.equal(first.rules.minutes,20);
  ai.cancel();
});

test('shoreline, transit, gap and proof have distinct evidence and stable IDs', () => {
  const ctx = read();
  const list = assess(ctx,ctx.rules);
  assert.deepEqual(list.map(f => f.priority), ['优先核查','关注区域','数据不足','已有解释']);
  assert.equal(list[0].meters,45);
  assert.match(list[0].summary,/26 分钟/);
  assert.equal(list[2].area,undefined);
  assert.equal(list[2].event.path.length,2);
  assert.match(list[2].summary,/37 分钟/);
  assert.match(list[3].business,/B-061/);
  ctx.observations.reverse();
  assert.deepEqual(assess(ctx,ctx.rules).reverse(), list);
});
test('route rules are restated, scoped and saved only after confirmation; strict limits stay strict', async () => {
  setActivePinia(createPinia());
  const ai = useInsight(() => ({ scope, order, now, archived:true, events:[], coordinates:{} }));
  await ai.send('我想添加一条规则');
  assert.equal(ai.session.awaitingRule,true);
  await ai.send('距河边 80 米内，停车超过 26 分钟就通知运营负责人');
  assert.match(ai.plan.turns[1].text,/超过 26 分钟/);
  assert.equal(ai.plan.rules.action,'通知运营负责人');
  assert.equal(ai.savedRule,undefined);
  await ai.send('先不查');
  assert.equal(ai.savedRule,undefined);
  await ai.send('设置规则：水岸 80 米内停车超过 26 分钟就通知运营负责人');
  await ai.send('保存并核查');
  assert.equal(ai.savedRule.strict,true);
  assert.equal(ai.savedRule.meters,80);
  assert.equal(assess(ai.run.context,ai.run.rules)[0].priority,'关注区域');
  assert.equal(assess(ai.run.context,{ ...ai.run.rules, strict:false })[0].priority,'优先核查');
  assert.equal(useRiskLibrary().open({...scope,project:'other'}).rules[order.route],undefined);
  ai.cancel();
});
test('point clarification preserves coordinates, requires map approval and keeps private boundaries on their route', async () => {
  setActivePinia(createPinia());
  const ai = useInsight(() => ({ scope, order, now, archived:true, events:[], coordinates:{} }));
  await ai.send('我知道一个高危风险点，118.9671,32.1662');
  assert.equal(ai.session.point.name,'');
  await ai.send('这里是旧砂场');
  assert.deepEqual(ai.session.point.position,[118.9671,32.1662]);
  await ai.send('确认');
  assert.equal(ai.editingPoint,true);
  const book = useRiskLibrary().open(scope);
  assert.equal(book.places.length,0);
  const onlyConfirmed = { ...ai.ctx.rules,area:'仅风险点' };
  assert.equal(assess(ai.ctx,onlyConfirmed).length,0);
  ai.savePoint(ai.session.point);
  assert.equal(book.places.length,1);
  assert.equal(book.places[0].name,'旧砂场');
  assert.equal(ai.ctx.boundaries.filter(b=>b.privatePoint).length,1);
  assert.equal(assess(ai.ctx,onlyConfirmed)[0].area.name,'旧砂场');
  const other = service.read({ scope, order:{...order,route:'B → A'}, now, archived:true, events:[], coordinates:{}, privatePlaces:book.places });
  assert.equal(other.boundaries.some(b=>b.privatePoint),false);
  assert.equal(useRiskLibrary().open({...scope,tenant:'another'}).places.length,0);
  await ai.send('新增风险点：东门');
  await ai.send('取消标注');
  assert.equal(book.places.length,1);
});
test('AI points retain edits on rerun and parking counts distinguish events, orders, radius and dates', () => {
  setActivePinia(createPinia());
  const library = useRiskLibrary();
  const result = run();
  applyUpdate(result,progress(result,7000));
  library.collect(result);
  const book = library.open(scope);
  assert.equal(book.places.length,1);
  const place = book.places[0];
  assert.equal(place.reported,false);
  const ledger = plantStops([],now);
  ledger.push({...ledger[0]}, {...ledger[0],id:'other',route:'B → A'});
  const month = stopsAt(place,ledger,now,true);
  assert.equal(month.length,4);
  assert.equal(new Set(month.map(e=>e.order)).size,3);
  assert.equal(stopsAt(place,ledger,now,false).length,6);
  library.put(scope,{ ...place,name:'旧码头',radius:15 },order.id,{edit:place.id,confirm:true});
  library.collect(result);
  assert.equal(book.places.length,1);
  assert.equal(place.reported,true);
  assert.equal(place.name,'旧码头');
  assert.equal(stopsAt(place,ledger,now,true).length,2);
});
test('time and boundary error change the judgement without changing the record', () => {
  const r = run();
  assert.equal(assess(r.context,{...r.rules,minutes:26})[0].priority,'优先核查');
  assert.equal(assess(r.context,{...r.rules,meters:45})[0].priority,'需关注');
  assert.equal(assess(r.context,{...r.rules,meters:25})[0].priority,'关注区域');
  assert.equal(progress({...r,rules:{...r.rules,minutes:30}},7000).status,'无命中');
  assert.equal(progress(r,7000).status,'有命中');
});
test('proof must refer to this order, location and time', () => {
  for (const edit of [{order:'another'}, {center:[110,33]}, {to:1}]) {
    const ctx = read();
    Object.assign(ctx.observations[3].proof,edit);
    assert.notEqual(assess(ctx,ctx.rules)[3].priority,'已有解释');
  }
});
test('multistop, transfer, other cargo and cutoff are bounded by the actual leg', () => {
  const ctx = read();
  const [first,second,third,last] = ctx.observations;
  const leg = ctx.legs[0];
  leg.to = second.to;
  ctx.legs.push({...leg, id:'other', order:'other', to:last.to},
    {...leg, id:'handoff', plate:'苏A88888', from:third.from, to:last.to});
  third.leg = 'other';
  last.leg = 'handoff';
  assert.deepEqual(assess(ctx,ctx.rules).map(f=>f.event.id),[first.id,second.id]);
  last.plate = '苏A88888';
  assert.equal(assess(ctx,ctx.rules).length,3);
  ctx.cutoff = last.from;
  assert.equal(assess(ctx,ctx.rules).length,2);
});
test('partial results, cancellation, history and late callbacks cannot overwrite the active version', () => {
  const r = run();
  const partial = progress(r,4000);
  const done = progress(r,7000);
  assert.equal(partial.status,'部分结果');
  assert.equal(applyUpdate(r,partial),true);
  assert.equal(applyUpdate(r,progress(r,0)),false);
  for (const edit of [{scope:{...scope,tenant:'other'}},{scope:{...scope,project:'x'}},
    {scope:{...scope,order:'x'}},{analysisId:'b'},{version:2}]) assert.equal(applyUpdate(r,{...done,...edit}),false);
  r.status='已取消';
  assert.equal(applyUpdate(r,done),false);
  assert.equal(r.findings.length,partial.findings.length);
  assert.equal(progress(run(),4000,true).status,'失败');
  const next = run();
  assert.equal(applyUpdate(next,done),true);
  assert.equal(applyUpdate(next,partial),false);
  assert.match(explain(next,'核查依据',next.findings[0].id),/V1 · #1/);
});
test('no sample substitution for general orders or missing locations', () => {
  const r = run();
  const plain = service.read({ scope:{...scope,order:'other'},order:{...order,id:'other',sourceFields:[]},now,
    archived:false,events:[],coordinates:{} });
  assert.equal(plain.rules.scene,'通用运输');
  assert.equal(progress({...r,context:plain},7000).status,'数据不足');
  const context=read();
  context.observations[0].path=[];
  assert.equal(assess(context,context.rules)[0].priority,'数据不足');
});
