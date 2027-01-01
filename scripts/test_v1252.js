/**
 * v1.25.2 专项测试：直播自动换源误杀慢起播源
 *   现象：tsfile 类源启动期 core-idle 从进程启动到首帧一直是 true（实测 5~21s），
 *         旧轮询在宽限期内 2 次(3s)就判死换源，"换源超时"设置被架空。
 *   修复：启动期（未观测到 core-idle=false）宽限期内只等不判死，等满 timeoutSec 仍无画面才换线；
 *         播放中（出过画面）仍连续 3 次(4.5s)判中断。
 * 运行：node scripts/test_v1252.js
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
const fnStart = app.indexOf('function startEmbedStatePoll() {');
const fnEnd = app.indexOf('\nfunction stopEmbedStatePoll()', fnStart);
ok('存在 startEmbedStatePoll', fnStart > 0 && fnEnd > fnStart);
const fnSrc = app.slice(fnStart, fnEnd);
ok('启动期宽限期内只等不判死', /if \(!liveState\._started\) \{/.test(fnSrc) &&
  /if \(elapsed < graceMs\) \{ liveState\._idleStreak = 0; return; \}/.test(fnSrc));
ok('移除旧的宽限期 2 次(3s)早杀逻辑', !/need = Date\.now\(\) - startedAt < graceMs \? 2 : 3/.test(fnSrc));
ok('出画面判定：core-idle=false 置 _started 且清零连击', /if \(!idleNow && !eofNow\) \{/.test(fnSrc) &&
  /liveState\._started = true;/.test(fnSrc) && /liveState\._started = false;/.test(fnSrc));
ok('宽限期上限放宽到 30s', /Math\.max\(5000, Math\.min\(30000, \(liveState\.timeoutSec \|\| 8\) \* 1000\)\)/.test(fnSrc));
ok('播放中连续 3 次(4.5s)判中断保留', /liveState\._idleStreak >= 3/.test(fnSrc) && /播放中断/.test(fnSrc));
ok('换源超时选项含 30s', /\[5, 8, 12, 15, 20, 30\]/.test(app));
ok('提示文案改为起播等待上限', /起播等待上限/.test(app) && !/期内连续 2 次\(3s\)无画面即换源/.test(app));
ok('版本不低于 1.25.2', (() => { const a = pkg.version.split('.').map(Number), b = [1, 25, 2]; return a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] >= b[2]))); })());

// ---------- 2. 行为级：手动驱动轮询 + 假时钟 ----------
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

let queryIdle = true;
let queryEof = false;
const embedCalls = [];
const MS = {
  getSubscription: async () => ({ sites: [{ key: 's1', name: '站1', api: 'https://s1.example/api.php/provide/vod/' }], lives: [] }),
  getSettings: async () => ({}), saveSettings: async (p) => p,
  saveSubscription: async () => true, hasSubscription: async () => true,
  storeInfo: async () => ({ dir: '/d' }), exportBackup: async () => ({}), importBackup: async () => ({}),
  resetUserData: async () => ({}), readConfig: async () => '',
  appVersion: async () => '1.25.2', openWithPlayer: async () => ({}),
  detectPlayers: async () => ({ mpv: 'C:/mpv/mpv.exe' }),
  playExternal: async () => ({}), stopExternal: async () => ({}), proxyUrl: (u) => u,
  liveEmbed: async (key, url) => { embedCalls.push(url); return { ok: true, embedded: true, exe: 'mpv' }; },
  liveEmbedStop: async () => ({}),
  liveEmbedRect: () => {}, liveEmbedPip: async () => ({}), liveEmbedFullscreen: async () => ({}),
  liveEmbedInfo: async () => ({ fullscreen: false, pip: false }),
  liveEmbedCmd: async () => ({ ok: true }),
  liveEmbedQuery: async (prop) => {
    if (prop === 'core-idle') return { value: queryIdle };
    if (prop === 'eof-reached') return { value: queryEof };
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
const sandbox = {
  document: documentStub, window: { MediaShell: MS, addEventListener() {}, devicePixelRatio: 1 },
  localStorage: localStorageStub, MS, console,
  setTimeout, clearTimeout,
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await sleep(80);   // 等启动时 detectPlayers 异步完成
  ls.autoSwitch = true;
  ls.timeoutSec = 5;   // graceMs=5000ms
  const ch = { name: '慢源台', urls: ['http://s/slow1.m3u8', 'http://s/slow2.m3u8', 'http://s/slow3.m3u8'], good: {} };
  queryIdle = true;
  embedCalls.length = 0;
  api.livePlayChannel(ch, 0);
  await sleep(40);
  ok('已创建状态轮询', typeof pollFn === 'function' && ls.lineIdx === 0);

  // 模拟旧逻辑会误杀的 2 次轮询（1.5s / 3.0s，core-idle 恒 true）
  await pollFn();
  fakeNow += 1500; await pollFn();
  fakeNow += 1500; await pollFn();
  await sleep(30);
  ok('宽限期内连续 core-idle 不换线（3s 仍停在第 1 条）', ls.lineIdx === 0 && ch.good[ch.urls[0]] !== false && embedCalls.length === 1);

  // 满 5s 仍无画面 → 判起播超时并换线
  fakeNow += 2500;   // elapsed = 5500ms >= graceMs
  await pollFn();
  await sleep(450);   // 等 liveAutoNextLine 的 300ms 定时切台
  ok('满宽限期仍无画面 → 标坏线并切到第 2 条', ls.lineIdx === 1 && ch.good[ch.urls[0]] === false);

  // 第 2 条开始出画面（core-idle=false）→ 标记已起播
  await sleep(40);   // 等第二轮 startEmbedStatePoll 重建轮询
  fakeNow = ls._switchUntil + 100;   // 越过 3s 换源冷却
  queryIdle = false;
  await pollFn();
  ok('观测到 core-idle=false 后标记已起播', ls._started === true && ls.lineIdx === 1);

  // 播放中短暂卡顿：2 次无画面不换线，第 3 次才判中断
  queryIdle = true;
  fakeNow += 1500; await pollFn();
  fakeNow += 1500; await pollFn();
  ok('播放中连续 2 次(3s)无画面不换线（抗短暂缓冲）', ls.lineIdx === 1);
  fakeNow += 1500; await pollFn();
  await sleep(450);
  ok('播放中连续 3 次(4.5s)无画面 → 判中断并切到第 3 条', ls.lineIdx === 2 && ch.good[ch.urls[1]] === false);

  console.log('\nv1.25.2: ' + pass + '/' + (pass + fail));
  process.exit(fail ? 1 : 0);
})();
