/**
 * v1.16 启动提速 + 上下集 + 跳过片头片尾 专项测试（不依赖 Electron，vm 桩跑真实 app.js）
 * 运行：node scripts/test_v116.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
const ids = [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);

function mkEl(id) {
  return {
    id, className: '', textContent: '', innerHTML: '', value: '', disabled: false,
    style: {}, dataset: {}, children: [], _cls: new Set(),
    classList: {
      add(...c) { c.forEach((x) => this._o._cls.add(x)); },
      remove(...c) { c.forEach((x) => this._o._cls.delete(x)); },
      toggle(c, v) { if (v === undefined) v = !this._o._cls.has(c); v ? this._o._cls.add(c) : this._o._cls.delete(c); },
      contains(c) { return this._o._cls.has(c); },
    },
    querySelectorAll: () => [], querySelector: () => mkEl('q'),
    addEventListener() {}, appendChild(c) { this.children.push(c); }, removeChild() {},
    closest: () => null, getBoundingClientRect: () => ({ width: 800, height: 450 }),
    requestFullscreen() {}, click() {}, focus() {}, load() {}, pause() {}, play() { return Promise.resolve(); },
    getAttribute: () => null, setAttribute() {}, scrollIntoView() {},
  };
}
const els = {};
ids.forEach((i) => { els[i] = mkEl(i); els[i].classList._o = els[i]; });
const documentStub = {
  body: mkEl('body'), documentElement: mkEl('html'),
  querySelector(s) { const m = String(s).replace('#', '');
    if (m === 'body') return documentStub.body;
    if (!els[m]) { els[m] = mkEl(m); els[m].classList._o = els[m]; }
    return els[m]; },
  querySelectorAll: () => [], createElement: () => { const e = mkEl('new'); e.classList._o = e; return e; },
  addEventListener() {},
};
const MS = {
  getSubscription: async () => null, getSettings: async () => ({}),
  saveSettings: async (p) => p, saveSubscription: async () => true, hasSubscription: async () => false,
  storeInfo: async () => ({ dir: '/data' }), exportBackup: async () => ({}), importBackup: async () => ({}),
  resetUserData: async () => ({}), httpGet: async () => ({ status: 200, body: '{}' }), readConfig: async () => '',
  appVersion: async () => '1.16.0', openWithPlayer: async () => ({}), detectPlayers: async () => ({}),
  playExternal: async () => ({}), stopExternal: async () => ({}), proxyUrl: (u) => u,
  liveEmbedCmd: async () => ({}), liveEmbedStop: async () => ({}), liveEmbedQuery: async () => ({ value: false }),
  liveEmbedRect: () => {}, liveEmbedPip: async () => ({}),
};
const localStorageStub = { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = v; }, removeItem(k) { delete this._d[k]; } };
const sandbox = {
  document: documentStub, window: { MediaShell: MS, addEventListener() {}, devicePixelRatio: 1 },
  localStorage: localStorageStub, MS, console,
  setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame: (f) => f(),
  Math, Date, JSON, Array, Object, String, Number, Boolean, isFinite, parseInt, parseFloat,
  encodeURIComponent, decodeURIComponent, RegExp, Error, Promise, Set, Map, Uint8Array, ArrayBuffer,
  btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
};
sandbox.globalThis = sandbox;
sandbox.window.document = documentStub;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'), sandbox, { filename: 'app.js' });

const ST = () => sandbox.window.__msSelfTest.state;
const API = () => sandbox.window.__msSelfTest;

let pass = 0, fail = 0;
function ok(name, cond) { if (cond) { pass++; console.log('PASS  ' + name); } else { fail++; console.log('FAIL  ' + name); } }

// --- 结构检查 ---
ok('右下角浮层含全屏/小窗/上下集/跳过片头',
  /id="playerFloatActions"/.test(html) && /btnFullscreen/.test(html) && /btnPiP/.test(html) &&
  /btnPrevEp/.test(html) && /btnNextEp/.test(html) && /btnSkipIntro/.test(html));
ok('底部旧 player-tools 已移除（无重复 id）', !/id="playerTools"/.test(html));
ok('浮层 CSS 绝对定位在右下角', /\.player-float-actions\{[^}]*position:absolute[^}]*right:14px/.test(css));
ok('播放器库改为异步加载（app.js 后、非同步 script）',
  html.indexOf('<script src="app.js">') < html.indexOf('__ensurePlayerLibs') &&
  !/<script src="vendor\/hls\.min\.js">/.test(html));
ok('playEpisode 等待库就绪', /__ensurePlayerLibs/.test(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8')));

// --- getSkipSettings 默认值 ---
ST().settings = {};
let sk = API().getSkipSettings();
ok('片头片尾默认 90/120 秒', sk.intro === 90 && sk.outro === 120);
ST().settings = { skipIntro: 45, skipOutro: 0 };
sk = API().getSkipSettings();
ok('片头片尾读取自定义值（含关闭）', sk.intro === 45 && sk.outro === 0);
ST().settings = { skipIntro: -5, skipOutro: 'abc' };
sk = API().getSkipSettings();
ok('片头片尾非法值钳制为 0', sk.intro === 0 && sk.outro === 0);

// --- switchEpisode ---
const eps = [{ name: '第1集', url: 'http://a/1.m3u8' }, { name: '第2集', url: 'http://a/2.m3u8' }, { name: '第3集', url: 'http://a/3.m3u8' }];
ST().currentPlay = { title: '测试剧', episodes: eps, idx: 0, epIdx: 0, epName: '第1集' };
ST().settings = {};
ok('switchEpisode 越界（负数）返回 false', API().switchEpisode(-1) === false);
ok('switchEpisode 越界（超长）返回 false', API().switchEpisode(99) === false);
ok('switchEpisode 正常切换返回 true', API().switchEpisode(1) === true);
ok('切换后 idx/epName 同步', ST().currentPlay.idx === 1 && ST().currentPlay.epName === '第2集');
ok('切换后 lastPos/resume 清零', ST().currentPlay.lastPos === 0 && ST().currentPlay.resume === null);
API().switchEpisode(0);
ok('切到第1集后上一集按钮禁用', els['btnPrevEp'].disabled === true);
ok('切到第1集后下一集按钮可用', els['btnNextEp'].disabled === false);
API().switchEpisode(2);
ok('切到末集后下一集按钮禁用', els['btnNextEp'].disabled === true);

// --- handleSkipOnTimeUpdate：片头按钮显隐 ---
ST().settings = { skipIntro: 90, skipOutro: 0 };
const skipBtn = els['btnSkipIntro'];
API().resetSkipState();
API().handleSkipOnTimeUpdate({ currentTime: 10, duration: 600 });
ok('片头区间显示"跳过片头"按钮', !skipBtn.classList.contains('hidden'));
API().handleSkipOnTimeUpdate({ currentTime: 120, duration: 600 });
ok('过片头后隐藏"跳过片头"按钮', skipBtn.classList.contains('hidden'));
ST().settings = { skipIntro: 0, skipOutro: 0 };
API().handleSkipOnTimeUpdate({ currentTime: 10, duration: 600 });
ok('关闭片头跳过后不显示按钮', skipBtn.classList.contains('hidden'));

// --- handleSkipOnTimeUpdate：片尾自动下一集 ---
// v1.19 起片尾默认按片长自适应（600s → 48s）。这里显式关掉自适应，
// 保持本用例原本对「固定 120s 触发点」的验证；自适应规则由 test_v119.js 覆盖。
ST().settings = { skipIntro: 0, skipOutro: 120, skipOutroAuto: false };
ST().currentPlay = { title: '测试剧', episodes: eps, idx: 0, epIdx: 0, epName: '第1集' };
API().resetSkipState();
API().handleSkipOnTimeUpdate({ currentTime: 100, duration: 600 });
ok('距片尾很远不触发下一集', ST().currentPlay.idx === 0);
API().handleSkipOnTimeUpdate({ currentTime: 500, duration: 600 });
ok('进入片尾区间自动切到下一集', ST().currentPlay.idx === 1);
// switchEpisode 会 resetSkipState（含 outroFired=false），切集后标志复位是正确行为；
// 验证同一集内重复喂时间点不会二次触发：把 idx 手动留在 1，再喂片尾时间点，
// 应再次向后切（说明标志已随切集复位），而不是卡住不动。
API().handleSkipOnTimeUpdate({ currentTime: 520, duration: 600 });
ok('切集后标志复位、片尾逻辑对新集继续生效', ST().currentPlay.idx === 2);
// 最后一集不越界
API().switchEpisode(2);
API().resetSkipState();
API().handleSkipOnTimeUpdate({ currentTime: 500, duration: 600 });
ok('末集片尾不越界切换', ST().currentPlay.idx === 2);
// 片尾区间不能落在开头 40% 之前（防止短片误判）
API().switchEpisode(0);
API().resetSkipState();
API().handleSkipOnTimeUpdate({ currentTime: 2, duration: 100 });
ok('超短片开头不误判片尾', ST().currentPlay.idx === 0 && ST().outroFired === false);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
