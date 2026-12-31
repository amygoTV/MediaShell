/**
 * v1.25 专项测试：
 *   ① ESC 只退出全屏、不杀 mpv（input.conf ESC ignore + --input-vo-keyboard=no + 焦点回归 + 意外退出兜底）
 *   ② 直播换源判定超时可视化设定（#selLiveTimeout 落盘）
 * 运行：node scripts/test_v125.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const app = read('app.js');
const main = read('main.js');
const css = read('style.css');
const pkg = JSON.parse(read('package.json'));

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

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
const els = {};
const documentStub = {
  body: mkEl('body'), documentElement: mkEl('html'),
  querySelector(s) {
    const m = String(s).replace('#', '');
    if (m === 'body') return documentStub.body;
    if (!els[m]) els[m] = mkEl(m);
    return els[m];
  },
  querySelectorAll: () => [], createElement: () => mkEl('new'),
  _keyHandlers: [],
  addEventListener(type, fn) { if (type === 'keydown') this._keyHandlers.push(fn); },
};
const ls = { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = v; }, removeItem(k) { delete this._d[k]; } };
const consoleStub = { log() {}, warn() {}, error() {} };

const fsCalls = [];
let savedSettings = null;
const MS = {
  getSubscription: async () => ({ sites: [], lives: [] }),
  getSettings: async () => ({}), saveSettings: async (p) => { savedSettings = p; return p; },
  saveSubscription: async () => true, hasSubscription: async () => true,
  storeInfo: async () => ({ dir: '/d' }), exportBackup: async () => ({}), importBackup: async () => ({}),
  resetUserData: async () => ({}), readConfig: async () => '',
  appVersion: async () => '1.25.0', openWithPlayer: async () => ({}),
  detectPlayers: async () => ({ mpv: 'C:/mpv/mpv.exe' }),
  playExternal: async () => ({}), stopExternal: async () => ({}), proxyUrl: (u) => u,
  liveEmbedFullscreen: (on) => { fsCalls.push(on); return Promise.resolve({ ok: true, fullscreen: on }); },
  onLiveEmbedFullscreenChanged() {}, onLiveEmbedEvent() {},
  liveEmbedPip: async () => ({ ok: true }), liveEmbedCmd: async () => ({ ok: true }),
  liveEmbedQuery: async () => ({ value: false }), liveEmbedInfo: async () => ({ fullscreen: false, pip: false }),
  notify: async () => ({}),
};
const sandbox = {
  console: consoleStub, localStorage: ls, document: documentStub, MS,
  window: {}, setTimeout, clearTimeout, setInterval, clearInterval,
  navigator: { userAgent: 'test' }, location: { href: 'file:///index.html' },
  performance: { now: () => Date.now() }, URL, URLSearchParams, fetch: async () => ({ ok: false }),
  Uint8Array, TextDecoder, TextEncoder, btoa, atob, encodeURIComponent, decodeURIComponent,
  Image: function () {}, Audio: function () {}, EventSource: function () {},
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.MediaShell = MS;
vm.createContext(sandbox);
vm.runInContext(app + '\nwindow.__msSelfTest = { liveState, bindLiveControls, saveLiveSettings, updateLiveFsButton };', sandbox, { filename: 'app.js' });
const api = sandbox.__msSelfTest;
const lsState = api.liveState;

// ---------- 1. 静态断言 ----------
const conf = main.slice(main.indexOf('function embedInputConf'), main.indexOf('// 连接 mpv 的 IPC'));
ok('input.conf 屏蔽 mpv 内置 ESC quit', /'ESC ignore'/.test(conf));
ok('input.conf 仍屏蔽 q/Q', /'q ignore'/.test(conf) && /'Q ignore'/.test(conf));
ok('mpv 启动参数禁用视频窗口键盘输入', /'--input-vo-keyboard=no'/.test(main));
const fsFn = main.slice(main.indexOf('function setEmbedFullscreen'), main.indexOf("ipcMain.handle('live-embed-fullscreen'"));
ok('进入全屏后把焦点交还主窗口', /win\.focus\(\); win\.webContents\.focus\(\)/.test(fsFn));
const startFn = main.slice(main.indexOf("ipcMain.handle('live-embed'"), main.indexOf('// 主窗口移动/缩放'));
ok('mpv 意外退出时收掉全屏并同步渲染层', /child\.on\('exit'/.test(startFn) &&
  /if \(embedFullscreen\)/.test(startFn) && /live-embed-fullscreen-changed', false/.test(startFn));
ok('ESC keydown 单例绑定且只退全屏（非 toggle）',
  /if \(!bindLiveControls\._escBound\)/.test(app) &&
  /if \(e\.key === 'Escape' && liveState\.fullscreen\)/.test(app) &&
  /MS\.liveEmbedFullscreen\(false\)/.test(app) &&
  !/if \(e\.key === 'Escape' && liveState\.fullscreen\) liveToggleFullscreen\(\)/.test(app));
ok('直播工具栏提供换源超时下拉', /id="selLiveTimeout"/.test(app) && /换源超时/.test(app) && /\.live-timeout select/.test(css));
ok('换源超时选项覆盖 5~30 秒', /\[5, 8, 12, 15, 20, 30\]/.test(app));
ok('换源超时变更落盘', /liveState\.timeoutSec = Number\(e\.target\.value\)/.test(app) && /saveLiveSettings\(\)/.test(app));
ok('版本不低于 1.25.0', (() => { const a = pkg.version.split('.').map(Number), b = [1, 25, 0]; return a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] >= b[2]))); })());

// ---------- 2. 行为级：ESC 退全屏不会反向重进 ----------
api.bindLiveControls();
api.bindLiveControls();
ok('重复 bindLiveControls 不累积 keydown 监听器', documentStub._keyHandlers.length === 1);
lsState.fullscreen = true;
fsCalls.length = 0;
documentStub._keyHandlers[0]({ key: 'Escape' });
ok('ESC 只请求退出全屏(false)', fsCalls.length === 1 && fsCalls[0] === false);
ok('ESC 同步复位本地全屏标记', lsState.fullscreen === false);

// 模拟 Electron leave-full-screen 先到、keydown 后到的竞态
lsState.fullscreen = false;
fsCalls.length = 0;
documentStub._keyHandlers[0]({ key: 'Escape' });
ok('leave-full-screen 已复位后 ESC 不再发任何切换', fsCalls.length === 0);

// ---------- 3. 超时落盘 ----------
const sel = documentStub.querySelector('#selLiveTimeout');
sel.value = '12';
lsState.timeoutSec = Number(sel.value);
api.saveLiveSettings();
ok('换源超时写入 ms_live_timeout 与 settings.liveTimeout',
  ls.getItem('ms_live_timeout') === '12' && savedSettings && savedSettings.liveTimeout === 12);

console.log('\n通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
