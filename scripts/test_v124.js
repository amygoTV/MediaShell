/**
 * v1.24 专项测试：
 *   ① 直播自动换源（mpv end-file 事件 + core-idle/eof-reached 轮询兜底 + 内嵌启动失败先换线）
 *   ② 直播页常驻说明文字移除（仅保留动态状态与短暂 toast）
 * 运行：node scripts/test_v124.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const app = read('app.js');
const main = read('main.js');
const preload = read('preload.js');
const html = read('index.html');
const css = read('style.css');

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

// ---------- 轻量 DOM 桩 ----------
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

const embedCalls = [];
let embedEventHandler = null;
let liveEmbedOk = true;
let queryIdle = false;
const MS = {
  getSubscription: async () => ({ sites: [{ key: 's1', name: '站1', api: 'https://s1.example/api.php/provide/vod/' }], lives: [] }),
  getSettings: async () => ({}), saveSettings: async (p) => p,
  saveSubscription: async () => true, hasSubscription: async () => true,
  storeInfo: async () => ({ dir: '/d' }), exportBackup: async () => ({}), importBackup: async () => ({}),
  resetUserData: async () => ({}), readConfig: async () => '',
  appVersion: async () => '1.24.0', openWithPlayer: async () => ({}),
  detectPlayers: async () => ({ mpv: 'C:/mpv/mpv.exe' }),
  playExternal: async () => ({}), stopExternal: async () => ({}), proxyUrl: (u) => u,
  liveEmbed: async (key, url) => {
    embedCalls.push(url);
    return liveEmbedOk ? { ok: true, embedded: true, exe: 'mpv' } : { error: 'ipc-connect-failed' };
  },
  liveEmbedStop: async () => ({}),
  liveEmbedRect: () => {}, liveEmbedPip: async () => ({}), liveEmbedFullscreen: async () => ({}),
  liveEmbedInfo: async () => ({ fullscreen: false, pip: false }),
  liveEmbedCmd: async () => ({ ok: true }),
  liveEmbedQuery: async (prop) => {
    if (prop === 'core-idle') return { value: queryIdle };
    if (prop === 'eof-reached') return { value: false };
    return { value: false };
  },
  onLiveEmbedEvent: (cb) => { embedEventHandler = cb; },
  onLiveEmbedFullscreenChanged: () => {},
  onLiveOverlayAction: () => {},
};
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
vm.runInContext(app, sandbox, { filename: 'app.js' });
const api = sandbox.window.__msSelfTest;
const ls = api.liveState;

// ---------- 1. 静态链路 ----------
const parseFn = main.slice(main.indexOf('function parseEmbedIpc'), main.indexOf('async function ensureEmbedSock'));
ok('主进程解析 mpv end-file 事件并转发', /obj\.event === 'end-file'/.test(parseFn) &&
  /webContents\.send\('live-embed-event'/.test(parseFn));
ok('主进程过滤主动停播 quit/stop/redirect', /reason !== 'quit'/.test(parseFn) &&
  /reason !== 'stop'/.test(parseFn) && /reason !== 'redirect'/.test(parseFn));
ok('preload 单例订阅 live-embed-event（不累积监听器）', /removeListener\('live-embed-event', embedEventHandler\)/.test(preload) &&
  /onLiveEmbedEvent:/.test(preload));
ok('渲染层订阅断流事件并自动换线', /MS\.onLiveEmbedEvent/.test(app) && /ev\.event !== 'end-file'/.test(app));
ok('轮询检测 core-idle / eof-reached', /MS\.liveEmbedQuery\('core-idle'\)/.test(app) &&
  /MS\.liveEmbedQuery\('eof-reached'\)/.test(app));
ok('内嵌启动失败先自动换源而非立即退独立窗口', /内嵌启动失败：/.test(app) &&
  /tried\.size < ch\.urls\.length/.test(app));
ok('换源冷却窗口 + 播放 token 防旧事件误触发', /_switchUntil = Date\.now\(\) \+ 3000/.test(app) &&
  /_playToken = \(liveState\._playToken \|\| 0\) \+ 1/.test(app));
ok('直播页提供自动换源开关并落盘', /id="swLiveAutoSwitch"/.test(app) &&
  /saveLS\('ms_live_auto_switch', liveState\.autoSwitch\)/.test(app));
ok('CSS 有自动换源开关样式', /\.live-auto-switch\{/.test(css));

// ---------- 2. 移除直播页常驻文字 ----------
ok('移除底部 .live-hint 说明', !/live-hint/.test(app));
ok('移除播放区中央「播放器未启动」说明文字', !/播放器未启动/.test(app) && !/live-external-title/.test(app) && !/live-external-desc/.test(app));
ok('#liveMsg 默认隐藏（无常驻提示）', /<span id="liveMsg" class="live-msg-inline hidden"><\/span>/.test(app));
ok('直播消息统一走短暂 toast', /function liveShowMsg\(text\) \{\s*toast\(text\);\s*\}/.test(app));
ok('保留动态播放状态胶囊', /<span class="live-state-chip hidden" id="liveStateChip">/.test(app));

// ---------- 3. 行为级验证（等启动异步 detectPlayers 完成后再开播）----------
ok('自动换源默认开启', ls.autoSwitch === true);
setTimeout(() => {
api.bindLiveControls();   // 注册 live-embed-event 等直播控件事件
ok('渲染层已订阅 mpv 断流事件', typeof embedEventHandler === 'function');
const ch = { name: '测试台', urls: ['http://t/bad1.m3u8', 'http://t/bad2.m3u8', 'http://t/good3.m3u8'], good: {} };
const origTimeout = ls.timeoutSec;
ls.autoSwitch = true;
ls.timeoutSec = 5;   // v1.25.2 起：宽限期 5s（起播期 core-idle 持续 true，等满 5s 才判死）

// 3a) 轮询发现坏线 → 单向推进到好线并停住
queryIdle = true;
embedCalls.length = 0;
api.livePlayChannel(ch, 0);
ok('首次开播走第 1 条线路', ls.lineIdx === 0 && embedCalls.length === 1);

setTimeout(() => {
  ok('宽限期内不误杀慢起播源（3.6s 仍在第 1 条）', ls.lineIdx === 0 && ch.good[ch.urls[0]] !== false);
}, 3600);

setTimeout(() => {
  ok('起播超时(满 5s)判死 → 自动切第 2 条并标记坏线', ls.lineIdx === 1 && ch.good[ch.urls[0]] === false);
}, 6600);

setTimeout(() => {
  ok('第 2 条起播超时 → 单向推进到第 3 条（不来回跳）', ls.lineIdx === 2 && ch.good[ch.urls[1]] === false);
  ok('第 3 条正常出画面后不再换线', embedCalls.length === 3 && ls.lineIdx === 2);

  // 3b) end-file 事件触发换线（等开播微任务完成再发事件）
  const ch2 = { name: '事件台', urls: ['http://e/1.m3u8', 'http://e/2.m3u8'], good: {} };
  queryIdle = false;
  ls._switchUntil = 0;
  api.livePlayChannel(ch2, 0);
  ok('新频道从第 1 条起播', ls.lineIdx === 0);
  setTimeout(() => {
    if (embedEventHandler) embedEventHandler({ event: 'end-file', reason: 'error' });
    ok('end-file(error) 进入换源冷却并标记坏线', ls._switchUntil > Date.now() && ch2.good[ch2.urls[0]] === false);
    setTimeout(() => {
      ok('end-file(error) 自动切到第 2 条线路', ls.lineIdx === 1);

      // 3c) 主动停播事件不换线
      const before = ls.lineIdx;
      ls._switchUntil = 0;
      if (embedEventHandler) embedEventHandler({ event: 'end-file', reason: 'quit' });
      ok('quit/stop 事件不触发换线', ls.lineIdx === before);

      // 3d) 开关关闭时不换线
      ls.autoSwitch = false;
      ls._switchUntil = 0;
      const ch3 = { name: '关开关台', urls: ['http://off/1.m3u8', 'http://off/2.m3u8'], good: {} };
      api.livePlayChannel(ch3, 0);
      setTimeout(() => {
        if (embedEventHandler) embedEventHandler({ event: 'end-file', reason: 'error' });
        ok('关闭自动换源后 end-file 不切线路', ls.lineIdx === 0 && !ch3.good[ch3.urls[0]]);

        // 3e) 内嵌启动失败先换线（开关打开时）
        ls.autoSwitch = true;
        liveEmbedOk = false;
        const ch4 = { name: '启动失败台', urls: ['http://fail/1.m3u8', 'http://fail/2.m3u8'], good: {} };
        api.livePlayChannel(ch4, 0);
        setTimeout(() => {
          ok('内嵌启动失败即标记坏线并进入换源', ch4.good[ch4.urls[0]] === false && ls._switchUntil > Date.now());
          setTimeout(() => {
            ok('内嵌启动失败自动切到第 2 条', ls.lineIdx === 1);
            liveEmbedOk = true;
            ls.timeoutSec = origTimeout;
            api.stopEmbedStatePoll();
            console.log('\n通过 ' + pass + ' / ' + (pass + fail));
            process.exit(fail ? 1 : 0);
          }, 400);
        }, 20);
      }, 20);
    }, 400);
  }, 20);
}, 13700);
}, 80);
