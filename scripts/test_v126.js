/**
 * v1.26.0 专项测试：直播画面卡住自动换源 + 换源策略优化
 *   现象：起播后若画面冻住 / 反复缓冲，mpv 既不 core-idle 也不 eof，旧轮询只看 idle/eof 会一直不管；
 *         全部线路都失败后旧逻辑只 toast 一句就永久停住。
 *   修复：① 轮询新增 time-pos / paused-for-cache，已起播后 time-pos 连续 6s 无前进（或不可读）
 *           即判「画面卡住 / 缓冲卡住」并换源；暂停/冷却期/换台不误判。
 *         ② 全部线路都失败 → 自动轮转重试（退避 4s→8s→16s→30s 封顶），手动切台/点线路/出画面重置轮次。
 * 运行：node scripts/test_v126.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const app = read('app.js');
const html = read('index.html');
const pkg = JSON.parse(read('package.json'));

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

// ---------- 1. 源码结构断言 ----------
ok('版本不低于 1.26.0', (() => { const a = pkg.version.split('.').map(Number), b = [1, 26, 0]; return a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] >= b[2]))); })());
ok('卡顿阈值常量 LIVE_STALL_MS = 6000', /const LIVE_STALL_MS = 6000;/.test(app));
ok('轮询新增 time-pos 且轮询同时查 paused-for-cache', /MS\.liveEmbedQuery\('time-pos'\)/.test(app) && /MS\.liveEmbedQuery\('paused-for-cache'\)/.test(app));
ok('含画面卡住与缓冲卡住两种换源原因', /画面卡住/.test(app) && /缓冲卡住/.test(app));
ok('全部线路失败改为自动轮转重试（退避常量存在）', /const LIVE_RETRY_BASE_MS = 4000;/.test(app) && /const LIVE_RETRY_MAX_MS = 30000;/.test(app) && /后自动重试（第 /.test(app));
ok('liveStop 清除待执行的轮转定时器', /if \(liveState\._retryTimer\) \{ clearTimeout\(liveState\._retryTimer\); liveState\._retryTimer = null; \}/.test(app));

// ---------- 2. 行为级：假时钟 + 手动驱动轮询 ----------
const ids = [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
function mkEl(id) {
  return {
    id, className: '', textContent: '', innerHTML: '', value: '', disabled: false, checked: false,
    style: {}, dataset: {}, children: [],
    classList: {
      _s: new Set(),
      add(...c) { c.forEach((x) => this._s.add(x)); },
      remove(...c) { c.forEach((x) => this._s.delete(x)); },
      toggle(c, v) { if (v === undefined) v = !this._s.has(c); v ? this._s.add(c) : this._s.delete(c); },
      contains(c) { return this._s.has(c); },
    },
    querySelectorAll: () => [], querySelector: () => mkEl('q'),
    addEventListener() {}, appendChild(c) { this.children.push(c); }, removeChild() {},
    closest: () => null, getBoundingClientRect: () => ({ width: 800, height: 450 }),
    requestFullscreen() {}, click() {}, focus() {}, load() {}, pause() {},
    play() { return Promise.resolve(); }, getAttribute: () => null, setAttribute() {},
    insertAdjacentHTML() {},
  };
}
const els = {}; ids.forEach((i) => { els[i] = mkEl(i); });
const documentStub = {
  body: mkEl('body'), documentElement: mkEl('html'),
  querySelector(s) {
    const m = String(s).replace('#', '');
    if (m === 'body') return documentStub.body;
    if (!els[m]) els[m] = mkEl(m);
    return els[m];
  },
  querySelectorAll: () => [], createElement: () => mkEl('new'), addEventListener() {},
};
const localStorageStub = {
  _d: {}, getItem(k) { return this._d[k] || null; },
  setItem(k, v) { this._d[k] = v; }, removeItem(k) { delete this._d[k]; },
};

// mpv 属性状态（由测试驱动）
let qPause = false, qIdle = false, qEof = false, qPos = 10, qPfc = false;
const embedCalls = [];
const MS = {
  getSubscription: async () => ({ sites: [{ key: 's1', name: '站1', api: 'https://s1.example/api.php/provide/vod/' }], lives: [] }),
  getSettings: async () => ({}), saveSettings: async (p) => p,
  saveSubscription: async () => true, hasSubscription: async () => true,
  storeInfo: async () => ({ dir: '/d' }), exportBackup: async () => ({}), importBackup: async () => ({}),
  resetUserData: async () => ({}), readConfig: async () => '',
  appVersion: async () => pkg.version, openWithPlayer: async () => ({}),
  detectPlayers: async () => ({ mpv: 'C:/mpv/mpv.exe' }),
  playExternal: async () => ({}), stopExternal: async () => ({}), proxyUrl: (u) => u,
  liveEmbed: async (key, url) => { embedCalls.push(url); return { ok: true, embedded: true, exe: 'mpv' }; },
  liveEmbedStop: async () => ({}),
  liveEmbedRect: () => {}, liveEmbedPip: async () => ({}), liveEmbedFullscreen: async () => ({}),
  liveEmbedInfo: async () => ({ fullscreen: false, pip: false }),
  liveEmbedCmd: async () => ({ ok: true }),
  liveEmbedQuery: async (prop) => {
    if (prop === 'pause') return { value: qPause };
    if (prop === 'core-idle') return { value: qIdle };
    if (prop === 'eof-reached') return { value: qEof };
    if (prop === 'time-pos') return qPos == null ? { error: 'property unavailable' } : { value: qPos };
    if (prop === 'paused-for-cache') return { value: qPfc };
    return { value: false };
  },
  onLiveEmbedEvent: () => {}, onLiveEmbedFullscreenChanged: () => {}, onLiveOverlayAction: () => {},
};

const RealDate = Date;
let fakeNow = 1000000;
function FakeDate(...a) { return new RealDate(...a); }
FakeDate.now = () => fakeNow;
FakeDate.prototype = RealDate.prototype;
FakeDate.parse = RealDate.parse; FakeDate.UTC = RealDate.UTC;

let pollFn = null;
// 拦截 >=1000ms 的大定时器（轮转退避），由测试手动触发；小定时器（300ms 换线）走真实时间
const bigTimers = [];
let bigSeq = 0;
const realSetTimeout = setTimeout;
function fakeSetTimeout(fn, ms, ...a) {
  if (ms >= 1000) { const h = { id: ++bigSeq, fn, ms, a, kind: 'big' }; bigTimers.push(h); return h; }
  return realSetTimeout(fn, ms, ...a);
}
function fakeClearTimeout(h) {
  if (h && h.kind === 'big') { const i = bigTimers.indexOf(h); if (i >= 0) bigTimers.splice(i, 1); return; }
  clearTimeout(h);
}

const sandbox = {
  document: documentStub, window: { MediaShell: MS, addEventListener() {}, devicePixelRatio: 1 },
  localStorage: localStorageStub, MS, console,
  setTimeout: fakeSetTimeout, clearTimeout: fakeClearTimeout,
  setInterval: (fn) => { pollFn = fn; return { fn }; },
  clearInterval: (h) => { if (pollFn === (h && h.fn)) pollFn = null; },
  requestAnimationFrame: (f) => f(),
  Date: FakeDate,
  Math, JSON, Array, Object, String, Number, Boolean, isFinite, parseInt, parseFloat,
  encodeURIComponent, decodeURIComponent, RegExp, Error, Promise, Set, Map, Uint8Array, ArrayBuffer,
  btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
};
sandbox.globalThis = sandbox; sandbox.window.document = documentStub;
vm.createContext(sandbox);
vm.runInContext(app, sandbox, { filename: 'app.js' });
const api = sandbox.window.__msSelfTest;
const ls = api.liveState;
const sleep = (ms) => new Promise((r) => realSetTimeout(r, ms));
const tick = async () => { fakeNow += 1500; await pollFn(); };

(async () => {
  await sleep(80);   // 等启动异步完成
  ls.autoSwitch = true;
  ls.timeoutSec = 5;   // graceMs=5000ms
  ls._switchUntil = 0;

  // ===== 场景 A：已起播后画面停滞 → 6s 自动换源 =====
  qPause = false; qIdle = false; qEof = false; qPos = 10; qPfc = false;
  const ch1 = { name: '卡顿台', urls: ['u1', 'u2', 'u3'], good: {} };
  embedCalls.length = 0;
  api.livePlayChannel(ch1, 0);
  await sleep(40);
  await pollFn();   // 出画面，建立 time-pos 基准
  ok('起播出画面：标记已起播并建立 time-pos 基准', ls._started === true && ls._lastPos === 10 && ls._lastPosAt === fakeNow);

  await tick(); await tick(); await tick();   // 停滞 4.5s
  ok('画面停滞 4.5s 内不换线（抗短暂缓冲）', ls.lineIdx === 0 && ch1.good['u1'] !== false);
  await tick();   // 6.0s
  await sleep(450);   // 等 300ms 换线定时
  ok('画面停滞满 6s → 判「画面卡住」并自动切到线路2', ls.lineIdx === 1 && ch1.good['u1'] === false && embedCalls.length === 2);

  // ===== 场景 B：time-pos 正常前进 → 不换线 =====
  fakeNow = ls._switchUntil + 100;   // 越过换源冷却
  qIdle = false; qPos = 50; qPfc = false;
  await pollFn();   // 新线路出画面
  for (let i = 0; i < 8; i++) { fakeNow += 1500; qPos += 1.5; await pollFn(); }   // 12s 正常播放
  ok('time-pos 正常前进 12s 不误判换线', ls.lineIdx === 1 && ch1.good['u2'] !== false && embedCalls.length === 2);

  // ===== 场景 C：暂停时不判卡 =====
  qPause = true; qPos = 50;
  for (let i = 0; i < 8; i++) { fakeNow += 1500; await pollFn(); }
  ok('用户暂停期间不判卡、不换线且清空卡顿基准', ls.lineIdx === 1 && ls._lastPos == null && ls._cacheSince === 0);
  qPause = false;

  // ===== 场景 D：time-pos 不可读 + paused-for-cache → 缓冲卡住 6s 换源 =====
  const ch2 = { name: '缓冲台', urls: ['v1', 'v2'], good: {} };
  qIdle = false; qPos = 20; qPfc = false; ls._switchUntil = 0;
  api.livePlayChannel(ch2, 0);
  await sleep(40);
  await pollFn();   // 建立基准
  qPos = null; qPfc = true;   // time-pos 读不到，处于缓冲
  await tick(); await tick(); await tick();   // 4.5s
  ok('缓冲 4.5s 内不换线', ls.lineIdx === 0 && ch2.good['v1'] !== false);
  await tick();   // 6.0s
  await sleep(450);
  ok('缓冲持续满 6s → 判「缓冲卡住」并自动切到线路2', ls.lineIdx === 1 && ch2.good['v1'] === false);

  // ===== 场景 E：全部线路失败 → 轮转重试 + 指数退避 + 手动切台重置 =====
  const ch3 = { name: '全坏台', urls: ['w1', 'w2'], good: {} };
  qPause = false; qIdle = true; qEof = false; qPos = null; qPfc = false;
  ls._switchUntil = 0; ls._autoRound = 0; bigTimers.length = 0; ls._retryTimer = null;
  api.livePlayChannel(ch3, 0);
  await sleep(40);
  fakeNow += 5500; await pollFn(); await sleep(450);   // 线路1 起播超时 → 切线路2
  ok('全坏台：线路1 起播超时 → 切线路2', ls.lineIdx === 1 && ch3.good['w1'] === false);
  fakeNow = ls._switchUntil + 100;
  fakeNow += 5500; await pollFn(); await sleep(60);   // 线路2 也起播超时 → 进入轮转
  const t4 = bigTimers.find((t) => t.ms === 4000);
  ok('全部线路失败 → 进入轮转退避（第1轮 4000ms，不再永久停住）', ls._autoRound === 1 && !!t4 && ls._retryTimer === t4 && ls.lineIdx === 1);
  t4.fn();   // 触发轮转
  await sleep(450);
  ok('轮转触发：回到线路1重新开始新一轮（轮次保留）', ls.lineIdx === 0 && ls._autoRound === 1 && ls._autoTried && ls._autoTried.size === 1 && ls._autoTried.has(0));
  // 第 2 轮全失败 → 退避翻倍到 8000ms
  ls._switchUntil = 0; fakeNow += 5500; await pollFn(); await sleep(450);   // 线路1 超时 → 线路2
  fakeNow = ls._switchUntil + 100;
  fakeNow += 5500; await pollFn(); await sleep(60);
  const t8 = bigTimers.find((t) => t.ms === 8000);
  ok('第2轮全失败：退避翻倍到 8000ms', ls._autoRound === 2 && !!t8 && ls._retryTimer === t8);
  // 等待期间手动切台 → 取消待执行的轮转并清零轮次
  const ch4 = { name: '切台', urls: ['x1'], good: {} };
  qIdle = false; qPos = 5;
  api.livePlayChannel(ch4, 0);
  await sleep(40);
  ok('手动切台取消待执行的轮转定时器并清零轮次', ls._retryTimer === null && ls._autoRound === 0 && !bigTimers.includes(t8));

  // ===== 场景 F：出画面成功 → 轮转退避清零、手动点线路新会话 =====
  qPause = false; qIdle = false; qPos = 7; qPfc = false;
  await pollFn();
  ok('出画面即视为成功并清零轮转轮次', ls._started === true && ls._autoRound === 0);

  console.log('\nv1.26.0: ' + pass + '/' + (pass + fail));
  process.exit(fail ? 1 : 0);
})();
