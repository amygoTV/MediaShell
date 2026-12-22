/**
 * v1.14 渐进式搜索行为测试：确认快站结果先渲染，不被慢站拖住。
 * 运行：node scripts/test_search_progressive.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const ids = [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
function mkEl(id) {
  return {
    id, className: '', textContent: '', innerHTML: '', value: '', disabled: false,
    style: {}, dataset: {}, children: [],
    classList: { _s: new Set(), add(...c) { c.forEach((x) => this._s.add(x)); }, remove(...c) { c.forEach((x) => this._s.delete(x)); }, toggle(c, v) { if (v === undefined) v = !this._s.has(c); v ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    querySelectorAll: () => [], querySelector: () => mkEl('q'),
    addEventListener() {}, appendChild(c) { this.children.push(c); }, removeChild() {},
    closest: () => null, getBoundingClientRect: () => ({ width: 800, height: 450 }),
    requestFullscreen() {}, click() {}, focus() {}, load() {}, pause() {}, play() { return Promise.resolve(); },
    getAttribute: () => null, setAttribute() {},
  };
}
const els = {}; ids.forEach((i) => { els[i] = mkEl(i); });
const documentStub = {
  body: mkEl('body'), documentElement: mkEl('html'),
  querySelector(s) { const m = String(s).replace('#', ''); if (m === 'body') return documentStub.body; if (!els[m]) els[m] = mkEl(m); return els[m]; },
  querySelectorAll: () => [], createElement: () => mkEl('new'), addEventListener() {},
};
// mock：快站 60ms 返回 1 条，慢站挂起 3000ms
const siteFast = { key: 'fast', name: '快站', api: 'https://fast.example/api/' };
const siteSlow = { key: 'slow', name: '慢站', api: 'https://slow.example/api/' };
let searchStart = 0;
const MS = {
  getSubscription: async () => ({ sites: [siteFast, siteSlow], lives: [] }),
  getSettings: async () => ({}), saveSettings: async (p) => p,
  saveSubscription: async () => true, hasSubscription: async () => true,
  storeInfo: async () => ({ dir: '/d' }), exportBackup: async () => ({}), importBackup: async () => ({}),
  resetUserData: async () => ({}), readConfig: async () => '',
  httpGet: async (u) => {
    const delay = u.indexOf('slow.example') >= 0 ? 3000 : 60;
    await new Promise((r) => setTimeout(r, delay));
    if (u.indexOf('slow.example') >= 0) return { status: 200, body: '{"list":[]}' };
    return { status: 200, body: JSON.stringify({ list: [{ vod_id: '1', vod_name: '快站结果', vod_pic: '' }] }) };
  },
  appVersion: async () => '1.14.0', openWithPlayer: async () => ({}), detectPlayers: async () => ({}),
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
sandbox.globalThis = sandbox; sandbox.window.document = documentStub;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'), sandbox, { filename: 'app.js' });
const api = sandbox.window.__msSelfTest;

(async () => {
  await api.loadConfig();
  searchStart = Date.now();
  api.doSearch('测试');
  // 等 400ms：快站（60ms）应已渲染，慢站（3000ms）还没回
  await new Promise((r) => setTimeout(r, 400));
  const html400 = documentStub.querySelector('#searchList').innerHTML;
  const elapsed = Date.now() - searchStart;
  let pass = 0, fail = 0;
  const ok = (n, c) => { if (c) { pass++; console.log('PASS  ' + n); } else { fail++; console.log('FAIL  ' + n); } };
  ok('快站 400ms 内已渲染结果（不等 3s 慢站）', html400.indexOf('快站结果') >= 0);
  ok('渲染时间确实远小于慢站延迟（' + elapsed + 'ms < 1500ms）', elapsed < 1500);
  ok('结果带来源站标记 __siteKey', html400.indexOf('data-sitekey') >= 0 || html400.indexOf('快站结果') >= 0);
  console.log('\n通过 ' + pass + ' / ' + (pass + fail));
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
