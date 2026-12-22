/**
 * v1.18 专项测试：播放器稳定性（Referer / 画质选择 / FLV / 线路健康）
 * 运行：node scripts/test_v118.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const appSrc = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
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
let externalCalls = [];
const MS = {
  getSubscription: async () => null, getSettings: async () => ({}),
  saveSettings: async (p) => p, saveSubscription: async () => true, hasSubscription: async () => false,
  storeInfo: async () => ({ dir: '/data' }), exportBackup: async () => ({}), importBackup: async () => ({}),
  resetUserData: async () => ({}), httpGet: async () => ({ status: 200, body: '{}' }), readConfig: async () => '',
  appVersion: async () => '1.18.0',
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
let pass = 0, fail = 0;
function ok(name, cond) { if (cond) { pass++; console.log('PASS  ' + name); } else { fail++; console.log('FAIL  ' + name); } }

// ---------- Referer ----------
ok('siteReferer 优先用站点显式配置', API().siteReferer({ api: 'https://api.a.com/api.php', referer: 'https://ref.b.com/' }) === 'https://ref.b.com/');
ok('siteReferer 回退到 API origin', API().siteReferer({ api: 'https://api.c.com/api.php?id=1' }) === 'https://api.c.com/');
ok('renderDetail 给每个 ep 补 referer', /e\.referer = referer/.test(appSrc));
ok('playEpisode 接住 ep.referer', /state\.currentPlay\.referer = ep\.referer/.test(appSrc));

// ---------- HLS 画质选择 ----------
const settingCalls = [];
const artStub = {
  setting: { update: (cfg) => settingCalls.push(cfg) },
  notice: {},
};
const hlsStub = {
  levels: [{ height: 480, bitrate: 1000000 }, { height: 1080, bitrate: 5000000 }, { height: 720, bitrate: 3000000 }],
  currentLevel: -1,
};
API().installHlsQualitySetting(artStub, hlsStub);
const qcfg = settingCalls[0];
ok('画质选择器已注册到 ArtPlayer 设置', !!qcfg && qcfg.name === 'ms-quality' && qcfg.html === '画质');
ok('画质档位按码率降序且含自动', qcfg && JSON.stringify(qcfg.selector.map((x) => x.html)) === JSON.stringify(['1080P', '720P', '480P', '自动']));
if (qcfg) qcfg.onSelect(qcfg.selector[0]);
ok('选档写回 hls.currentLevel', hlsStub.currentLevel === 1);
ok('选择后有 notice 提示（ArtPlayer setter）', artStub.notice.show === '画质: 1080P');

// ---------- FLV ----------
let created = null;
const playerStub = {
  attachMediaElement() {}, load() {}, play() { return Promise.resolve(); }, pause() {}, destroy() {}, on() {},
};
sandbox.window.mpegts = {
  Events: { ERROR: 'error' },
  createPlayer: (cfg) => { created = cfg; return playerStub; },
};
API().state.currentPlay = { title: '测试片', srcName: '线路A', epName: '第1集' };
API().makeFlvLoader({} , 'https://v.test/a.flv', null);
ok('FLV 走 mpegts.js 且 type=flv', created && created.type === 'flv' && /a\.flv/.test(created.url));
ok('FLV 播放器实例已挂到 state', sandbox.window.__msSelfTest.state.artFlv === playerStub);
externalCalls = [];
API().fallbackToExternalPlayer('https://v.test/b.flv', '测试片', 'FLV 失败');
ok('兜底调用系统播放器并带集名', externalCalls.length === 1 && externalCalls[0].title === '测试片_第1集');

// ---------- 线路健康 ----------
const KEY = API().vodLineKey('测试片', '线路A');
ok('线路健康 key 唯一', KEY === '测试片|线路A');
ok('初始线路无分数', API().vodLineScore('测试片', '线路A') === 0);
API().vodLineMark('测试片', '线路A', true);
ok('健康线路得 +1', API().vodLineScore('测试片', '线路A') === 1);
API().vodLineMark('测试片', '线路A', false);
ok('失败线路得 -1', API().vodLineScore('测试片', '线路A') === -1);
const rec = JSON.parse(localStorageStub.getItem('ms_vod_line_health'))[KEY];
rec.at = Date.now() - 11 * 60 * 1000;
localStorageStub.setItem('ms_vod_line_health', JSON.stringify({ [KEY]: rec }));
ok('失败记录超过 10 分钟后回中性', API().vodLineScore('测试片', '线路A') === 0);

// ---------- 静态接线 ----------
const fn = appSrc.slice(appSrc.indexOf('function vodAutoNextLine('), appSrc.indexOf('function playEpisode('));
ok('换线前标记当前线路失败', /vodLineMark\(cp\.title, badSrc/.test(fn));
ok('换线按健康度分数排序', /order\.sort/.test(fn) && /vodLineScore\(cp\.title/.test(fn));
ok('换线时同步 srcName', /cp\.srcName = src\.name/.test(fn));
ok('稳定播放 2.5s 才记健康', /2500/.test(appSrc) && /vodLineMark\(cp\.title, cp\.srcName/.test(appSrc));
const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const probe = mainSrc.slice(mainSrc.indexOf("ipcMain.handle('probe-stream'"), mainSrc.indexOf("ipcMain.handle('probe-stream'") + 1800);
ok('probe-stream 改用浏览器 UA + 连接池', /DEFAULT_UA/.test(probe) && /agentFor\(u\)/.test(probe) && !/'User-Agent':\s*'okhttp\/3\.15'/.test(probe));

console.log('\n通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
