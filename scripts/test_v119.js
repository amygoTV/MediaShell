/**
 * v1.19 专项测试：播放偏好记忆 / 缓冲提示 / 片尾自适应
 * 运行：node scripts/test_v119.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
const appSrc = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const ids = [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);

function mkEl(id) {
  const el = {
    id, className: '', textContent: '', innerHTML: '', value: '', disabled: false, checked: false,
    style: {}, dataset: {}, children: [], _cls: new Set(), _ev: {},
    classList: {
      add(...c) { c.forEach((x) => this._o._cls.add(x)); },
      remove(...c) { c.forEach((x) => this._o._cls.delete(x)); },
      toggle(c, v) { if (v === undefined) v = !this._o._cls.has(c); v ? this._o._cls.add(c) : this._o._cls.delete(c); },
      contains(c) { return this._o._cls.has(c); },
    },
    querySelectorAll: () => [], querySelector: () => mkEl('q'),
    addEventListener(t, fn) { (this._ev[t] = this._ev[t] || []).push(fn); },
    emit(t) { (this._ev[t] || []).forEach((f) => f()); },
    appendChild(c) { this.children.push(c); }, removeChild() {},
    closest: () => null, getBoundingClientRect: () => ({ width: 800, height: 450 }),
    requestFullscreen() {}, click() {}, focus() {}, load() {}, pause() {}, play() { return Promise.resolve(); },
    getAttribute: () => null, setAttribute() {}, scrollIntoView() {},
  };
  el.classList._o = el;
  return el;
}
const els = {};
ids.forEach((i) => { els[i] = mkEl(i); els[i].classList._o = els[i]; });
const documentStub = {
  body: mkEl('body'), documentElement: mkEl('html'),
  querySelector(s) {
    const m = String(s).replace('#', '');
    if (m === 'body') return documentStub.body;
    if (!els[m]) { els[m] = mkEl(m); els[m].classList._o = els[m]; }
    return els[m];
  },
  querySelectorAll: () => [], createElement: () => { const e = mkEl('new'); e.classList._o = e; return e; },
  addEventListener() {},
};
let externalCalls = [];
const MS = {
  getSubscription: async () => null, getSettings: async () => ({}),
  saveSettings: async (p) => p, saveSubscription: async () => true, hasSubscription: async () => false,
  storeInfo: async () => ({ dir: '/data' }), exportBackup: async () => ({}), importBackup: async () => ({}),
  resetUserData: async () => ({}), httpGet: async () => ({ status: 200, body: '{}' }), readConfig: async () => '',
  appVersion: async () => '1.19.0',
  openWithPlayer: async (url, title) => { externalCalls.push({ url, title }); return {}; },
  detectPlayers: async () => ({ mpv: true }), playExternal: async () => ({}), stopExternal: async () => ({}),
  proxyUrl: (u) => u, liveEmbedCmd: async () => ({}), liveEmbedStop: async () => ({}),
  liveEmbedQuery: async () => ({ value: false }), liveEmbedRect: () => {}, liveEmbedPip: async () => ({}),
};
const localStorageStub = {
  _d: {}, getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
  setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; },
};
const sandbox = {
  document: documentStub, window: { MediaShell: MS, addEventListener() {}, devicePixelRatio: 1 },
  localStorage: localStorageStub, MS, console,
  setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame: (f) => f(),
  Math, Date, JSON, Array, Object, String, Number, Boolean, isFinite, parseInt, parseFloat,
  encodeURIComponent, decodeURIComponent, RegExp, Error, Promise, Set, Map, URL, Uint8Array, ArrayBuffer,
  btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
};
sandbox.globalThis = sandbox;
sandbox.window.document = documentStub;
vm.createContext(sandbox);
vm.runInContext(appSrc, sandbox, { filename: 'app.js' });

const API = () => sandbox.window.__msSelfTest;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function ok(name, cond) { if (cond) { pass++; console.log('PASS  ' + name); } else { fail++; console.log('FAIL  ' + name); } }

async function main() {
  // ---------- 音量 / 倍速记忆 ----------
  localStorageStub.removeItem('ms_play_prefs');
  let p = API().getPlayPrefs();
  ok('播放偏好默认 1.0x / 100% / 非静音', p.volume === 1 && p.rate === 1 && p.muted === false);

  API().savePlayPrefs({ volume: 0.4, muted: true, rate: 1.5 });
  p = API().getPlayPrefs();
  ok('播放偏好可持久化到 localStorage', p.volume === 0.4 && p.muted === true && p.rate === 1.5);

  API().savePlayPrefs({ rate: 2 });
  p = API().getPlayPrefs();
  ok('部分更新保留其它字段', p.volume === 0.4 && p.rate === 2);

  localStorageStub.setItem('ms_play_prefs', JSON.stringify({ volume: 99, rate: -3, muted: 'x' }));
  p = API().getPlayPrefs();
  ok('非法偏好值被钳制回安全范围', p.volume === 1 && p.rate === 1 && p.muted === true);

  const pv = { volume: 1, muted: false, playbackRate: 1 };
  API().savePlayPrefs({ volume: 0.3, muted: true, rate: 1.25 });
  API().applyPlayPrefs(pv);
  ok('applyPlayPrefs 恢复到 video 元素', pv.volume === 0.3 && pv.muted === true && pv.playbackRate === 1.25);

  // 用户通过控制栏调整 → 事件触发 → 异步落盘
  localStorageStub.removeItem('ms_play_prefs');
  const recV = mkEl('video');
  recV.volume = 0.66; recV.muted = false; recV.playbackRate = 1.75;
  API().bindPlayPrefsRecorder(recV);
  recV.emit('volumechange'); recV.emit('ratechange');
  await sleep(320);
  p = API().getPlayPrefs();
  ok('volumechange/ratechange 触发记忆写回', p.volume === 0.66 && p.rate === 1.75);

  // ---------- 缓冲提示 ----------
  const buf = els['playerBuffering'];
  ok('缓冲提示 DOM 存在', !!buf);
  API().showBuffering(false);
  ok('缓冲提示默认隐藏', buf.classList.contains('hidden'));
  API().showBuffering(true);
  ok('showBuffering(true) 显示遮罩', !buf.classList.contains('hidden'));
  API().showBuffering(false);
  ok('showBuffering(false) 隐藏遮罩', buf.classList.contains('hidden'));

  const hintV = mkEl('video');
  API().state.art = { video: hintV };
  API().bindBufferingHint(hintV, API().state.art);
  hintV.emit('waiting');
  ok('waiting 不立即闪现（300ms 延迟）', buf.classList.contains('hidden'));
  await sleep(360);
  ok('持续等待后显示缓冲提示', !buf.classList.contains('hidden'));
  hintV.emit('playing');
  ok('恢复播放立即隐藏缓冲提示', buf.classList.contains('hidden'));
  hintV.emit('stalled');
  await sleep(360);
  ok('stalled 也会触发缓冲提示', !buf.classList.contains('hidden'));
  hintV.emit('seeked');
  ok('seek 完成隐藏缓冲提示', buf.classList.contains('hidden'));

  // ---------- 片尾自适应 ----------
  API().state.settings = {};
  ok('长剧保持固定 120s', API().effectiveOutro(2700) === 120);
  ok('10 分钟剧缩到 48s', API().effectiveOutro(600) === 48);
  ok('3 分钟短剧缩到 15s', API().effectiveOutro(180) === 15);
  ok('30s 短片不超总时长 30%', API().effectiveOutro(30) === 9);
  API().state.settings = { skipOutroAuto: false };
  ok('关闭自适应回退固定值', API().effectiveOutro(180) === 120);
  API().state.settings = { skipOutro: 0 };
  ok('片尾关闭时恒为 0', API().effectiveOutro(180) === 0);
  API().state.settings = { skipOutro: 10 };
  ok('用户秒数小于自适应上限时不放大', API().effectiveOutro(180) === 10);
  API().state.settings = {};

  // ---------- 静态接线 ----------
  const timeupdateFn = appSrc.slice(appSrc.indexOf('function handleSkipOnTimeUpdate('), appSrc.indexOf('\n}\n', appSrc.indexOf('function handleSkipOnTimeUpdate(')) + 3);
  ok('timeupdate 使用自适应片尾', /effectiveOutro\(dur\)/.test(timeupdateFn));
  const playFn = appSrc.slice(appSrc.indexOf('function playEpisode('), appSrc.indexOf('\n// ---- 播放 / 暂停 ----'));
  ok('播放器创建时恢复偏好', /applyPlayPrefs\(video\)/.test(playFn));
  ok('播放器创建时绑定记忆与缓冲', /bindPlayPrefsRecorder\(video\)/.test(playFn) && /bindBufferingHint\(video, artInst\)/.test(playFn));
  const destroyFn = appSrc.slice(appSrc.indexOf('function destroyArt('), appSrc.indexOf('\n// v1.18：线路粒度'));
  ok('销毁播放器时清缓冲遮罩', /showBuffering\(false\)/.test(destroyFn));
  ok('设置面板有片尾自适应开关', /id="swOutroAuto"/.test(html));
  ok('设置保存写回 skipOutroAuto', /skipOutroAuto:\s*!.*swOutroAuto/.test(appSrc));
  ok('缓冲遮罩不拦截点击', /\.player-buffering\{[^}]*pointer-events:\s*none/.test(css));
  const ver = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const [maj, min] = ver.split('.').map(Number);
  ok('版本不低于 1.19.0', maj > 1 || (maj === 1 && min >= 19));

  console.log('\n通过 ' + pass + ' / ' + (pass + fail));
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
