import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';

async function start(t) {
  const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
  t.after(() => vite.close());
  return vite;
}

const project = (id, name, createdAt) => ({ id, name, createdAt });
const scope = (projectId = null, turns = []) => ({ id: projectId ?? 'general', projectId, turns });

test('V281 推荐指令按会话能力过滤；首次选最近创建项目、以后优先恢复上次选择', async t => {
  const vite = await start(t);
  const { promptsFor, chooseProject, validateQuestion } = await vite.ssrLoadModule('/src/daka-chat/conversation.ts');
  assert.deepEqual(promptsFor(null).map(item => item.kind), ['location', 'track']);
  assert.deepEqual(promptsFor(null).map(item => item.title), ['查询车辆位置', '查询车辆轨迹']);
  assert.deepEqual(promptsFor('east').map(item => item.title), ['查询车辆位置', '查询车辆轨迹', '查询运单']);
  assert.deepEqual(promptsFor('east', true).map(item => item.kind), ['track', 'location', 'waybill']);
  assert.match(validateQuestion(promptsFor(null)[1].text), /补全/);
  assert.equal(validateQuestion('查询车辆京A12345的位置'), '');
  const available = [project('a', 'A', 1), project('b', 'B', 3), project('c', 'C', 2)];
  assert.equal(chooseProject(available).id, 'b');
  assert.equal(chooseProject([...available, project('d', 'D', 4)], 'c').id, 'c');
  assert.equal(chooseProject([], 'c'), undefined);
});

test('V281 查询保持对象不变，识别跨天时段，限制通用与其他项目的运单查询', async t => {
  const vite = await start(t);
  const { localAnswer } = await vite.ssrLoadModule('/src/daka-chat/localService.ts');
  const { readTrackRange } = await vite.ssrLoadModule('/src/daka-chat/conversation.ts');
  assert.equal(readTrackRange('2026-02-30 02:00 到 2026-03-02 02:00'), undefined);
  const range = readTrackRange('2026-12-27 23:00 到 2026-12-28 01:00');
  assert.equal(range.end - range.start, 2 * 3600000);
  assert.match(localAnswer('查京A12345在2026-12-27 23:00到2026-12-28 01:00的轨迹', scope()).title, /历史轨迹/);
  assert.match(localAnswer('查京A12345在2026-12-28 01:00到2026-12-27 23:00的轨迹', scope()).title, /时间范围有误/);
  assert.match(localAnswer('查京B11111定位', scope()).title, /^京B11111 · 未查到定位$/);
  assert.equal(localAnswer('查运单CW20261228001', scope()).title, '当前仅支持车辆查询');
  assert.match(localAnswer('查运单CW20261228001', scope('east')).title, /运输中/);
  assert.match(localAnswer('查运单CW20261228001', scope('north')).title, /未查到运单/);
  assert.match(localAnswer('生成表格', scope('east')).title, /不支持/);
});

test('V281 六票本地运单：状态、项目隔离、汇总及追问', async t => {
  const vite = await start(t);
  const { localAnswer } = await vite.ssrLoadModule('/src/daka-chat/localService.ts');
  const cases = [
    ['east', 'CW20261228001', '运输中'],
    ['east', 'CW20261228002', '已签收'],
    ['southwest', 'CW20261228003', '待发车'],
    ['southwest', 'CW20261228004', '在途异常'],
    ['north', 'CW20261228005', '待签收'],
    ['north', 'CW20261228006', '已签收'],
  ];
  for (const [projectId, id, status] of cases) {
    const answer = localAnswer(`查运单${id}的在途情况`, scope(projectId));
    assert.equal(answer.title, `${id} · ${status}`);
    assert.deepEqual(answer.facts.map(fact => fact.label), ['运输线路', '承运车辆', '节点时间']);
    assert.match(answer.facts[0].value, / → /);
    assert.match(answer.facts[2].value, /北京时间/);
    const other = projectId === 'east' ? 'north' : 'east';
    assert.equal(localAnswer(`查运单${id}`, scope(other)).title, `${id} · 未查到运单`);
    assert.equal(localAnswer(`查运单${id}`, scope()).title, '当前仅支持车辆查询');
    const prior = { id: 'previous', question: `查运单${id}`, at: 123, answer };
    assert.equal(localAnswer('这票运单签收了吗？', scope(projectId, [prior])).title, answer.title);
    assert.equal(localAnswer('这票运单签收了吗？', scope(other)).title, '需要运单号');
  }
  for (const projectId of ['east', 'southwest', 'north']) {
    const answer = localAnswer('当前项目有哪些运单？', scope(projectId));
    assert.match(answer.body, /有 2 票/);
    assert.deepEqual(answer.facts.map(fact => fact.label), cases.filter(c => c[0] === projectId).map(c => c[1]));
  }
  assert.equal(localAnswer('运单 CW20269999999 怎么样了', scope('east')).title, 'CW20269999999 · 未查到运单');
  assert.equal(localAnswer('cw20261228002签收了吗？', scope('east')).title, 'cw20261228002 · 已签收');
  assert.equal(localAnswer('查订单CW20261228002', scope('east')).title, '当前不支持查询订单');
  const vehicle = { id: 'vehicle', question: '查京A12345位置', at: 124, answer: localAnswer('查京A12345位置', scope()) };
  assert.match(localAnswer('刚才那辆车在哪？', scope('east', [vehicle])).title, /最近定位/);
});

test('V281 项目与通用会话独立；切换后迟到回答仍只写回原会话', async t => {
  const vite = await start(t);
  const { createLocalService } = await vite.ssrLoadModule('/src/daka-chat/localService.ts');
  const values = new Map();
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  const general = createLocalService('general', storage);
  const generalEntry = await general.open();
  assert.deepEqual(generalEntry.projects, []);
  await general.ask(generalEntry.current, 'g1', '查京A12345位置');
  const system = createLocalService('project', storage);
  const { current: east } = await system.open();
  assert.equal(east.projectId, 'east');
  assert.equal(east.turns.length, 0);
  const reply = system.ask(east, 'e1', '查京A12345位置');
  const north = await system.select('north');
  assert.equal(north.turns.length, 0);
  assert.match((await reply).answer.title, /最近定位/);
  assert.equal((await system.ask(north, 'n1', '它在哪')).answer.title, '需要车牌号');
  const restored = (await createLocalService('project', storage).open()).current;
  assert.equal(restored.projectId, 'north');
  assert.deepEqual(restored.turns.map(turn => turn.id), ['n1']);
  const reselected = await system.select('east');
  assert.deepEqual(reselected.turns.map(turn => turn.id), ['e1']);
  assert.match((await system.ask(reselected, 'e2', '它在哪')).answer.title, /京A12345/);
  await system.ask(reselected, 'e2', '它在哪');
  assert.equal(JSON.parse(values.get('daka:chewang:v281:project')).sent, 3);
  await assert.rejects(system.select('unavailable'));
});

test('V281 宿主桥只接收受信直接父窗口，并验证请求与会话归属', async t => {
  const vite = await start(t);
  const { createHostBridge } = await vite.ssrLoadModule('/src/daka-chat/hostBridge.ts');
  const sent = [];
  const submitted = [];
  const accepted = [];
  const parent = { postMessage: (msg, origin) => sent.push({ msg, origin }) };
  const originalLocation = globalThis.location;
  const originalWindow = globalThis.window;
  let handler;
  globalThis.location = { origin: 'http://127.0.0.1:5173' };
  globalThis.window = { parent, addEventListener: (_, fn) => { handler = fn; }, removeEventListener: () => { handler = undefined; } };
  const bridge = createHostBridge((text, scope) => submitted.push({ text, scope }),
    (scope, turnId) => accepted.push({ scope, turnId }));
  t.after(() => { bridge.dispose(); globalThis.location = originalLocation; globalThis.window = originalWindow; });
  const origin = globalThis.location.origin;
  function receive(data, source = parent, sender = origin) { handler({ source, origin: sender, data: { channel: 'daka-chat:v1', ...data } }); }
  const opening = bridge.service.open();
  const [{ msg: open, origin: target }] = sent;
  assert.equal(target, origin);
  assert.equal(open.type, 'open');
  const payload = { projects: [project('east', '华东', 1)], current: scope('east') };
  const response = { type: 'result', requestId: open.requestId, ok: true, payload };
  receive(response, {});
  receive(response, parent, 'https://other.invalid');
  bridge.context('east');
  assert.equal(sent.length, 1);
  receive(response);
  assert.deepEqual(await opening, payload);
  receive({ type: 'submit', text: '查车', conversationId: 'east' });
  assert.deepEqual(submitted, [{ text: '查车', scope: 'east' }]);
  const question = bridge.service.ask(scope('east'), 'q1', '查车');
  const { msg: ask } = sent.at(-1);
  receive({ type: 'accepted', requestId: ask.requestId }, {}, origin);
  assert.deepEqual(accepted, []);
  receive({ type: 'accepted', requestId: ask.requestId });
  assert.deepEqual(accepted, [{ scope: 'east', turnId: 'q1' }]);
  receive({ type: 'result', requestId: ask.requestId, ok: true, payload: { conversationId: 'north', turn: {} } });
  await assert.rejects(question, { code: 'unavailable' });
  const unauthorized = bridge.service.open();
  receive({ type: 'result', requestId: sent.at(-1).msg.requestId, ok: false, code: 'unmatched' });
  await assert.rejects(unauthorized, { code: 'unmatched' });
});

test('轨迹查询样例按北京时间解析并调用查询，同次提交不重复计次', async t => {
  const vite = await start(t);
  const { readTrackRange, companyDateTime } = await vite.ssrLoadModule('/src/daka-chat/conversation.ts');
  const { createLocalService } = await vite.ssrLoadModule('/src/daka-chat/localService.ts');
  const question = '查询车辆京A12345在2026年12月2日 10点-2026年12月2日 20点的车辆轨迹';
  const range = readTrackRange(question);
  assert.equal(companyDateTime(range.start), '2026-12-02 10:00:00');
  assert.equal(companyDateTime(range.end), '2026-12-02 20:00:00');
  assert.deepEqual(readTrackRange('2026年12月2日10点到20点'), range);
  assert.equal(companyDateTime(readTrackRange('2026年12月2日10时05分06秒—20:15:12').start), '2026-12-02 10:05:06');
  assert.equal(readTrackRange('2026年12月2日10点到2026年12月2日25点'), undefined);
  const calls = [];
  const storage = { getItem: () => null, setItem: () => {} };
  const service = createLocalService('project', storage, async query => {
    calls.push(query);
    return { title: `${query.plate} · 查询失败`, body: '接口权限不足' };
  });
  const { current } = await service.open();
  const one = service.ask(current, 'track', question);
  const two = service.ask(current, 'track', question);
  assert.deepEqual(await one, await two);
  assert.deepEqual(calls, [{ kind: 'track', plate: '京A12345', color: '黄色', ...range }]);
  assert.match((await one).answer.body, /接口权限不足/);
  assert.match((await service.ask(current, 'bad', '查京A12345在2026年12月2日的轨迹')).answer.title, /需要查询时段/);
  assert.match((await service.ask(current, 'waybill', '查运单CW20261228001')).answer.title, /运输中/);
  await service.ask(current, 'location', '查京A12345现在在哪');
  assert.deepEqual(calls.at(-1), { kind: 'location', plate: '京A12345' });
  assert.equal(calls.length, 2);
});

test('OpenAPI 轨迹参数、成功摘要、业务失败和无数据明确区分', async t => {
  const vite = await start(t);
  const { queryVehicleAnswer, validateVehicleQuery } = await vite.ssrLoadModule('/dev/localVehiclePlugin.ts');
  const startTime = Date.parse('2026-12-02T10:00:00+08:00');
  const track = { kind: 'track', plate: '京A12345', color: '黄色', start: startTime, end: startTime + 36000000 };
  assert.deepEqual(validateVehicleQuery(track, track.end), track);
  assert.equal(validateVehicleQuery({ ...track, color: '无色' }, track.end), undefined);
  const reply = await queryVehicleAnswer(track, async (endpoint, params) => {
    assert.equal(endpoint, 'routerPath');
    assert.deepEqual(params, { vclN: '京A12345', vco: '2', qryBtm: '2026-12-02 10:00:00', qryEtm: '2026-12-02 20:00:00', parkMins: '10' });
    return { mileage: 0, trackArray: [{ gtm: '20261202/120000', lon: 69900000, lat: 22800000, adr: '测试地点' }] };
  });
  assert.match(reply.title, /历史轨迹/);
  assert.match(reply.body, /一个有效定位点/);
  assert.equal(reply.facts.find(fact => fact.label === '行驶里程').value, '0 km');
  const noData = await queryVehicleAnswer(track, async () => { throw new Error('查询无数据'); });
  const failed = await queryVehicleAnswer(track, async () => { throw new Error('接口权限不足'); });
  assert.match(noData.title, /未查到轨迹/);
  assert.match(failed.title, /查询失败/);
  assert.match(failed.body, /接口权限不足.*未自动重试/);
});

test('助手切换只有车队管家和大卡数字人，默认大卡数字人且不带登录参数', async t => {
  const vite = await start(t);
  const { assistants, assistantRoute, defaultAssistant } = await vite.ssrLoadModule('/src/assistantRoutes.ts');
  assert.deepEqual(assistants.map(item => item.label), ['车队管家', '大卡数字人']);
  assert.equal(defaultAssistant, 'daka');
  assert.deepEqual(assistantRoute(defaultAssistant, {}), { name: 'daka-chat', query: {} });
  assert.deepEqual(assistantRoute('fleet', { mode: 'general', data: 'sample', token: 'do-not-forward' }), {
    name: 'home', query: { mode: 'general', data: 'sample' },
  });
  assert.equal(assistantRoute('board', {}), undefined);
});

test('消息按原会话 FIFO 执行；排队不含执行项，确认失败后继续，卸载不再派发', async t => {
  const vite = await start(t);
  const { createMessageQueue } = await vite.ssrLoadModule('/src/daka-chat/messageQueue.ts');
  const started = [];
  const failed = [];
  const tasks = new Map();
  const queue = createMessageQueue(({ scope: owner, id }) => {
    started.push([owner.id, id]);
    return new Promise((resolve, reject) => tasks.set(id, { resolve, reject }));
  }, item => failed.push(item.id));
  const east = scope('east');
  const north = scope('north');
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const waitingIds = id => (queue.waiting.get(id) ?? []).map(item => item.id);
  assert.equal(queue.enqueue(east, 'e1', '首条'), 0);
  assert.equal(queue.enqueue(east, 'e2', '第一条等待'), 1);
  assert.equal(queue.enqueue(east, 'e3', '第二条等待'), 2);
  assert.deepEqual(waitingIds('east'), ['e2', 'e3']);
  queue.update('east', 'e1', 'accepted');
  queue.update('east', 'e1', 'delayed');
  assert.equal(queue.active.get('east').accepted, true);
  assert.equal(queue.active.get('east').delayed, true);
  assert.equal(queue.enqueue(north, 'n1', '另一项目'), 0);
  assert.deepEqual(started, [['east', 'e1'], ['north', 'n1']]);
  tasks.get('e1').resolve();
  await tick();
  assert.equal(queue.active.get('east').id, 'e2');
  assert.deepEqual(waitingIds('east'), ['e3']);
  assert.deepEqual(waitingIds('north'), []);
  tasks.get('e2').reject(new Error('terminal failure'));
  await tick();
  assert.deepEqual(failed, ['e2']);
  assert.equal(queue.active.get('east').id, 'e3');
  assert.deepEqual(waitingIds('east'), []);
  tasks.get('e3').resolve();
  await tick();
  assert.equal(queue.active.has('east'), false);
  assert.equal(queue.enqueue(north, 'n2', '卸载前仍在等待'), 1);
  assert.deepEqual(started, [['east', 'e1'], ['north', 'n1'], ['east', 'e2'], ['east', 'e3']]);
  queue.dispose();
  tasks.get('n1').resolve();
  await tick();
  assert.equal(tasks.has('n2'), false);
});

test('宿主收到带提交标识的排队回执；等待超时后仍接受任务终态', async t => {
  const vite = await start(t);
  const { createHostBridge } = await vite.ssrLoadModule('/src/daka-chat/hostBridge.ts');
  const origin = 'http://127.0.0.1:5173';
  const sent = [];
  const delayed = [];
  const stored = [];
  const parent = { postMessage: message => sent.push(message) };
  const previousWindow = globalThis.window;
  const previousLocation = globalThis.location;
  let listener;
  globalThis.window = { parent, addEventListener: (_, fn) => { listener = fn; }, removeEventListener: () => {} };
  globalThis.location = { origin };
  const bridge = createHostBridge((...args) => stored.push(args), undefined, (...args) => delayed.push(args));
  t.after(() => { bridge.dispose(); globalThis.window = previousWindow; globalThis.location = previousLocation; });
  function receive(data) { listener({ source: parent, origin, data: { channel: 'daka-chat:v1', ...data } }); }
  const opening = bridge.service.open();
  receive({ type: 'result', requestId: sent.at(-1).requestId, ok: true, payload: { projects: [], current: scope() } });
  await opening;
  receive({ type: 'submit', conversationId: 'general', text: '查车', submissionId: 'app-1' });
  assert.deepEqual(stored, [['查车', 'general', 'app-1']]);
  bridge.sendState('general', 'queued', 'app-1', 2);
  assert.deepEqual(sent.at(-1), { channel: 'daka-chat:v1', type: 'sendState', conversationId: 'general', submissionId: 'app-1', status: 'queued', queueSize: 2 });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const response = bridge.service.ask(scope(), 'turn-1', '查车');
  const requestId = sent.at(-1).requestId;
  t.mock.timers.tick(45000);
  assert.deepEqual(delayed, [['general', 'turn-1']]);
  const turn = { id: 'turn-1', question: '查车', at: 1, answer: { title: '车辆', body: '查询完成' } };
  receive({ type: 'result', requestId, ok: true, payload: { conversationId: 'general', turn } });
  assert.deepEqual(await response, turn);
});
