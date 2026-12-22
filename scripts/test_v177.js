/**
 * v1.17 专项测试：失败源降级 + 配置四态 + 详情落盘（不依赖 Electron，vm 桩跑真实 app.js）
 * 运行：node scripts/test_v177.js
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
const MS = {
  getSubscription: async () => null, getSettings: async () => ({}),
  saveSettings: async (p) => p, saveSubscription: async () => true, hasSubscription: async () => false,
  storeInfo: async () => ({ dir: '/data' }), exportBackup: async () => ({}), importBackup: async () => ({}),
  resetUserData: async () => ({}), httpGet: async () => ({ status: 200, body: '{}' }), readConfig: async () => '',
  appVersion: async () => '1.17.0', openWithPlayer: async () => ({}), detectPlayers: async () => ({}),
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
vm.runInContext(appSrc, sandbox, { filename: 'app.js' });

const API = () => sandbox.window.__msSelfTest;
const ST = () => sandbox.window.__msSelfTest.state;

let pass = 0, fail = 0;
function ok(name, cond) { if (cond) { pass++; console.log('PASS  ' + name); } else { fail++; console.log('FAIL  ' + name); } }

// ---------- 失败源降级 ----------
ok('BENCH 参数：3 轮 / 30 分钟 / 双通道', API().BENCH.FAILED_ROUNDS === 3 && API().BENCH.REST_MS === 30 * 60 * 1000 && API().BENCH.LANES.length === 2);
ok('初始不休息', API().benchRemaining('site-a', 'search') === 0);
API().benchFailed('site-a', 'search');
ok('失败 1 轮不休息', API().benchRemaining('site-a', 'search') === 0);
API().benchFailed('site-a', 'search');
ok('失败 2 轮不休息', API().benchRemaining('site-a', 'search') === 0);
API().benchFailed('site-a', 'search');
const rem = API().benchRemaining('site-a', 'search');
ok('失败 3 轮进入休息（剩余接近 30 分钟）', rem > 29 * 60 * 1000 && rem <= 30 * 60 * 1000);
ok('benchActive 过滤休息站', JSON.stringify(API().benchActive([{ key: 'site-a' }, { key: 'site-b' }], 'search')) === JSON.stringify([{ key: 'site-b' }]));
ok('全站休息时全部恢复（不返回空）', (() => {
  API().benchFailed('site-b', 'search'); API().benchFailed('site-b', 'search'); API().benchFailed('site-b', 'search');
  return API().benchActive([{ key: 'site-a' }, { key: 'site-b' }], 'search').length === 2;
})());
API().benchAnswered('site-a', 'search');
ok('有响应清零休息', API().benchRemaining('site-a', 'search') === 0);
ok('search/discovery 双通道独立', (() => {
  API().benchFailed('site-c', 'discovery'); API().benchFailed('site-c', 'discovery'); API().benchFailed('site-c', 'discovery');
  return API().benchRemaining('site-c', 'discovery') > 0 && API().benchRemaining('site-c', 'search') === 0;
})());
ok('降级状态落盘到 localStorage', !!localStorageStub.getItem('ms_site_bench'));

// ---------- 配置四态 ----------
ok('UNREACHABLE：网络失败', API().classifyCfgRefresh({ error: 'timeout' }, {}) === 'UNREACHABLE');
ok('UNREACHABLE：空响应', API().classifyCfgRefresh({ body: '' }, {}) === 'UNREACHABLE');
ok('UNREACHABLE：null', API().classifyCfgRefresh(null, {}) === 'UNREACHABLE');
ok('REFUSED：非法 JSON', API().classifyCfgRefresh({ body: 'not json' }, {}) === 'REFUSED');
ok('REFUSED：服务端 msg', API().classifyCfgRefresh({ body: '{"msg":"配置不存在"}' }, {}) === 'REFUSED');
ok('REFUSED：空 sites', API().classifyCfgRefresh({ body: '{"sites":[]}' }, {}) === 'REFUSED');
ok('REFUSED：多级索引非末级', API().classifyCfgRefresh({ body: '{"urls":[...]}' }.body ? { body: '{"urls":[]}' } : null, {}) === 'REFUSED');
ok('SAME：配置未变', (() => {
  const c = { sites: [{ key: 'a', api: 'http://x' }] };
  return API().classifyCfgRefresh({ body: JSON.stringify(c) }, c) === 'SAME';
})());
ok('CHANGED：配置变化', API().classifyCfgRefresh({ body: '{"sites":[{"key":"b"}]}' }, { sites: [{ key: 'a' }] }) === 'CHANGED');
ok('CHANGED：首次无前值', API().classifyCfgRefresh({ body: '{"sites":[{"key":"a"}]}' }, null) === 'CHANGED');

// ---------- 详情落盘 ----------
ok('detailHash 稳定且区分不同键', (() => {
  const a = API().detailHash('cfg|site|id1'), b = API().detailHash('cfg|site|id1'), c = API().detailHash('cfg|site|id2');
  return a === b && a !== c;
})());
ST().config = { url: 'http://cfg' };
const site = { key: 'ksite', name: '测试站' };
const vod = { vod_id: '123', vod_name: '测试片', vod_play_from: '线路1', vod_play_url: '第1集$http://x/a.m3u8', vod_content: '简介' };
API().detailDiskPut(site, '123', vod);
ok('详情写入落盘缓存', !!localStorageStub.getItem('ms_detail_disk'));
ok('详情读回字段完整', (() => {
  const d = API().detailDiskGet(site, '123');
  return d && d.vod_name === '测试片' && d.vod_play_url.indexOf('a.m3u8') > 0;
})());
ok('不同片不串缓存', API().detailDiskGet(site, '456') === null);
ok('无可播放地址不写入', (() => {
  API().detailDiskPut(site, '789', { vod_id: '789', vod_name: '无地址' });
  return API().detailDiskGet(site, '789') === null;
})());
ok('TTL 过期返回 null 并清理', (() => {
  const items = JSON.parse(localStorageStub.getItem('ms_detail_disk'));
  const k = Object.keys(items.items)[0];
  items.items[k].at = Date.now() - 4 * 24 * 60 * 60 * 1000;  // 4 天前
  localStorageStub.setItem('ms_detail_disk', JSON.stringify(items));
  return API().detailDiskGet(site, '123') === null;
})());

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
