// 用真实 app.js 的请求边界回放分页、任务切换与增量历史上传。
const assert = require('node:assert/strict');
const {browser, bind} = require('./test_workspace_frontend');
function create() {const b = browser(); bind(b, 'pipeline'); return b;}
function summary(b, session, total, running = true) {
  const req = b.requests.filter(r => r.url.endsWith('/api/auto/status')).at(-1);
  b.reply(req, {config: {enabled: true}, state: {session_id: running ? session : null,
    running, stage: running ? 'detecting' : 'completed', status: running ? 'running' : 'completed', done: total, total},
    new: [], results_session_id: session, results_total: total, results_index: total});
}
const b = create();
assert.equal(b.requests.find(r => r.url.endsWith('/api/auto/status')).body.summary_only, true);
summary(b, 'first', 3);
assert.equal(b.context.autoResultsIndex, 0, '摘要不能把结果游标提前到末尾');
assert.match(b.context.document.getElementById('autoStatusBadge').textContent, /自动检测中/);
let req = b.requests.at(-1);
assert.ok(req.url.endsWith('/api/auto/results'));
b.reply(req, {session_id: 'first', new: [{proxy: 'http://a:80', valid: true}], results_index: 1, results_total: 3, has_more: true});
assert.equal(b.context.autoResultsIndex, 1);
b.runTimer(b.context.autoResultsTimer);
const stale = b.requests.at(-1);
assert.equal(stale.body.since, 1);
b.context.loadAutoStatus();
summary(b, 'second', 1);
const current = b.requests.at(-1);
b.reply(stale, {session_id: 'first', new: [{proxy: 'http://stale:80'}], results_index: 3, results_total: 3});
assert.equal(b.context.autoResultsIndex, 0);
b.reply(current, {session_id: 'second', new: [{proxy: 'http://b:80', valid: true}], results_index: 1, results_total: 1, has_more: false});
assert.equal(b.context.autoResultsIndex, 1);
assert.ok(!b.context.F.some(r => r.proxy.includes('stale')));

const ended = create();
summary(ended, 'ended', 1, false);
assert.ok(ended.requests.at(-1).url.endsWith('/api/auto/results'), '任务已结束也继续恢复尾页');

const history = create();
history.context.checkedIncremental = true;
for (let i = 0; i < 50000; i++) history.context.checkedProxies.add(`http://old:${i}`);
history.context.markChecked('http://new:80');
history.context.syncCheckedToServer();
history.runTimer(history.context.checkedSyncTimer);
let upload = history.requests.at(-1);
assert.ok(upload.url.endsWith('/api/checked/append'));
assert.deepEqual(upload.body.proxies, ['http://new:80']);
upload.onerror();
history.runTimer(history.context.checkedSyncTimer);
upload = history.requests.at(-1);
assert.deepEqual(upload.body.proxies, ['http://new:80']);
history.context.confirm = () => true;
history.context.clearCheckedHistory();
assert.equal(history.requests.at(-1), upload, '清空等待正在进行的追加完成');
history.reply(upload, {ok: true});
history.runTimer(history.context.checkedSyncTimer);
const clearing = history.requests.at(-1);
assert.ok(clearing.url.endsWith('/api/checked/save'));
assert.deepEqual(clearing.body.proxies, []);
history.context.markChecked('http://after-clear:80');
history.reply(clearing, {ok: true});
history.runTimer(history.context.checkedSyncTimer);
assert.deepEqual(history.requests.at(-1).body.proxies, ['http://after-clear:80']);

// 检测历史只服务 skip：force 模式（含“强制检测全部”）不写历史、不触发上传。
function autoRun(mode, proxy) {
  const b = create();
  b.context.checkedIncremental = true;
  b.context.processAutoRealtimeResults({config: {maintenance_mode: 'continuous', detect_mode: mode},
    state: {session_id: mode + '-run', running: true}, new: [{proxy, valid: true}]});
  return b;
}
const autoForce = autoRun('force', 'http://auto-force:80');
assert.equal(autoForce.context.getCheckedCount(), 0, 'force 自动结果不进入检测历史');
assert.equal(autoForce.context.checkedSyncTimer, null, 'force 自动结果不触发历史上传');
const autoSkip = autoRun('skip', 'http://auto-skip:80');
assert.equal(autoSkip.context.getCheckedCount(), 1, 'skip 自动结果保持写入检测历史');
autoSkip.context.syncCheckedToServer();
assert.ok(autoSkip.context.checkedSyncTimer, 'skip 自动结果应排队增量上传');
autoSkip.runTimer(autoSkip.context.checkedSyncTimer);
const autoUpload = autoSkip.requests.at(-1);
assert.ok(autoUpload.url.endsWith('/api/checked/append'));
assert.deepEqual(autoUpload.body.proxies, ['http://auto-skip:80']);
// 运行中的 run 以启动时的 detect_mode 为准（state.detect_mode），不被后来保存的配置改写。
const runMode = create();
runMode.context.checkedIncremental = true;
runMode.context.processAutoRealtimeResults({config: {maintenance_mode: 'continuous', detect_mode: 'skip'},
  state: {session_id: 'run-mode', running: true, detect_mode: 'force'}, new: [{proxy: 'http://run-mode-force:80', valid: true}]});
assert.equal(runMode.context.getCheckedCount(), 0, '本次 run 的 detect_mode 优先于当前保存的配置');

function manualRun(mode, force) {
  const b = create();
  b.context.checkedIncremental = true;
  b.context.setDetectMode(mode);
  b.context.proxyInput.value = 'http://manual-proxy:80';
  b.context.startCheck(Object.assign({skipAutoCheck: true}, force ? {force: true} : {}));
  const start = b.requests.find(r => r.url.endsWith('/api/start'));
  assert.ok(start, '手动检测应发出 /api/start');
  b.reply(start, {session_id: 'manual-' + mode + (force ? '-forced' : ''), total: 1});
  const pollReq = b.requests.filter(r => r.url.endsWith('/api/status')).at(-1);
  assert.ok(pollReq, '手动检测应轮询 /api/status');
  b.reply(pollReq, {new: [{proxy: 'http://manual-proxy:80', original: 'http://manual-proxy:80', valid: true}],
    total_done: 1, total: 1, finished: true});
  return b;
}
const manualSkip = manualRun('skip', false);
assert.equal(manualSkip.context.getCheckedCount(), 1, 'skip 手动检测写入检测历史');
assert.ok(manualSkip.context.checkedSyncTimer, 'skip 手动检测应排队历史增量上传');
assert.equal(manualSkip.context.checkRecordsHistory, true);
const manualForce = manualRun('force', false);
assert.equal(manualForce.context.getCheckedCount(), 0, 'force 手动检测不写检测历史');
assert.equal(manualForce.context.checkedSyncTimer, null);
assert.equal(manualForce.context.checkRecordsHistory, false);
const manualRecheck = manualRun('skip', true);
assert.equal(manualRecheck.context.getCheckedCount(), 0, '“强制检测全部”即使当前模式为 skip 也不写历史');
assert.equal(manualRecheck.context.checkRecordsHistory, false);
assert.equal(manualForce.context.shouldRecordChecked(false, 'skip'), true);
assert.equal(manualForce.context.shouldRecordChecked(false, 'force'), false);
assert.equal(manualForce.context.shouldRecordChecked(true, 'skip'), false);

// 刷新后恢复活动的手动检测：写入历史语义随活动会话持久化，不能因重载丢失。
const sharedRestore = new Map();
const beforeReload = browser(sharedRestore);
bind(beforeReload, 'restore_history');
beforeReload.context.checkedIncremental = true;
beforeReload.context.setDetectMode('skip');
beforeReload.context.proxyInput.value = 'http://restore-skip:80';
beforeReload.context.startCheck({skipAutoCheck: true});
beforeReload.reply(beforeReload.requests.find(r => r.url.endsWith('/api/start')),
  {session_id: 'restore-session', total: 1});
const activeKey = Array.from(sharedRestore.keys()).find(k => k.startsWith('proxy_checker_active_session'));
assert.ok(activeKey, '活动会话应写入本地存储');
assert.equal(JSON.parse(sharedRestore.get(activeKey)).record_history, true,
  '活动会话要持久化“写检测历史”语义');
// 旧版活动会话没有 record_history：按旧行为跟随当前检测模式（skip → 写）。
const legacyShared = new Map(sharedRestore);
const legacyActive = JSON.parse(legacyShared.get(activeKey));
delete legacyActive.record_history;
legacyShared.set(activeKey, JSON.stringify(legacyActive));
const afterReload = browser(sharedRestore);
bind(afterReload, 'restore_history');
afterReload.context.checkedIncremental = true;
const restorePoll = afterReload.requests.filter(r => r.url.endsWith('/api/status')).at(-1);
assert.ok(restorePoll, '刷新后应恢复活动会话并继续轮询');
afterReload.reply(restorePoll, {new: [{proxy: 'http://restore-skip:80', original: 'http://restore-skip:80', valid: true}],
  total_done: 1, total: 1, finished: true});
assert.equal(afterReload.context.getCheckedCount(), 1, '恢复的 skip 会话完成后仍写检测历史');
const legacyReload = browser(legacyShared);
bind(legacyReload, 'restore_history');
legacyReload.context.checkedIncremental = true;
assert.equal(legacyReload.context.checkRecordsHistory, true, '旧存档缺失 record_history 时按当前模式回退');
const legacyPoll = legacyReload.requests.filter(r => r.url.endsWith('/api/status')).at(-1);
assert.ok(legacyPoll, '旧存档也应恢复活动会话');
legacyReload.reply(legacyPoll, {new: [{proxy: 'http://legacy-restore:80', original: 'http://legacy-restore:80', valid: true}],
  total_done: 1, total: 1, finished: true});
assert.equal(legacyReload.context.getCheckedCount(), 1, '旧存档回退 skip 语义仍写检测历史');
// force 会话恢复后不写历史。
const sharedForce = new Map();
const forceStart = browser(sharedForce);
bind(forceStart, 'restore_force');
forceStart.context.checkedIncremental = true;
forceStart.context.setDetectMode('force');
forceStart.context.proxyInput.value = 'http://restore-force:80';
forceStart.context.startCheck({skipAutoCheck: true});
forceStart.reply(forceStart.requests.find(r => r.url.endsWith('/api/start')), {session_id: 'restore-force-session', total: 1});
const forceKey = Array.from(sharedForce.keys()).find(k => k.startsWith('proxy_checker_active_session'));
assert.equal(JSON.parse(sharedForce.get(forceKey)).record_history, false, 'force 活动会话应持久化 false');
const forceReload = browser(sharedForce);
bind(forceReload, 'restore_force');
forceReload.context.checkedIncremental = true;
assert.equal(forceReload.context.checkRecordsHistory, false, 'force 会话恢复后不写历史');
const forcePoll = forceReload.requests.filter(r => r.url.endsWith('/api/status')).at(-1);
assert.ok(forcePoll, 'force 会话也应恢复活动状态');
forceReload.reply(forcePoll, {new: [{proxy: 'http://restore-force:80', original: 'http://restore-force:80', valid: true}],
  total_done: 1, total: 1, finished: true});
assert.equal(forceReload.context.getCheckedCount(), 0, '恢复的 force 会话完成后不写检测历史');
console.log('frontend pipeline ok');
