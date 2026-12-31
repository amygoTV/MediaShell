/**
 * v1.25.1 专项测试：ESC 退全屏导致 leave-full-screen ↔ setEmbedFullscreen 无限递归崩溃
 * 运行：node scripts/test_v1251.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

// ---------- 1. 源码结构断言 ----------
const fnStart = main.indexOf('function setEmbedFullscreen(on) {');
const fnEnd = main.indexOf("\nipcMain.handle('live-embed-fullscreen'", fnStart);
ok('存在 setEmbedFullscreen', fnStart > 0 && fnEnd > fnStart);
const fnSrc = main.slice(fnStart, fnEnd);
ok('存在重入守卫 embedFsSyncing', /let embedFsSyncing = false/.test(main) && /embedFsSyncing = true/.test(fnSrc) && /finally\s*\{\s*embedFsSyncing = false/.test(fnSrc));
ok('幂等短路 on === embedFullscreen', /on = !!on;/.test(fnSrc) && /if \(embedFsSyncing \|\| on === embedFullscreen\)/.test(fnSrc));
ok('false 分支先翻转状态再改窗口全屏态',
  fnSrc.indexOf('embedFullscreen = false;') < fnSrc.indexOf('win.setFullScreen(false)'));

// ---------- 2. 行为级复现：模拟 ESC → leave-full-screen 同步重入 ----------
const ctx = {
  embedFullscreen: true,
  embedFsBounds: { x: 100, y: 100, width: 960, height: 540 },
  embedFsSyncing: false,
  embedPip: false,
  embedCarrier: {
    _bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    isDestroyed: () => false,
    getBounds() { return this._bounds; },
    setBounds(b) { this._bounds = b; },
    setAlwaysOnTop() {},
    showInactive() {},
  },
  win: {
    _fs: true, _calls: [],
    setFullScreen(v) {
      this._calls.push(v);
      if (!v && this._fs) {
        this._fs = false;
        // Electron 在 Windows 上退出全屏时派发 leave-full-screen
        onLeaveFullScreen();
      } else this._fs = !!v;
    },
    focus() {}, webContents: { focus() {}, send() {} },
  },
  showOverlay() {},
  syncEmbedCarrier() { this._synced = (this._synced || 0) + 1; },
  require: () => ({ screen: { getDisplayMatching: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }) } }),
};
let sent = [];
function onLeaveFullScreen() {
  if (!ctx.embedFullscreen) return;
  ctx.setEmbedFullscreen(false);
  sent.push(false);
}
vm.createContext(ctx);
vm.runInContext(fnSrc, ctx);

let threw = null;
try { onLeaveFullScreen(); } catch (e) { threw = e; }
ok('ESC → leave-full-screen 不抛 RangeError/栈溢出', !threw);
ok('退出后 embedFullscreen=false', ctx.embedFullscreen === false);
ok('win.setFullScreen(false) 仅调用 1 次（无递归）', ctx.win._calls.filter((v) => v === false).length === 1);
ok('承载窗口 bounds 复位到播放区', ctx.embedCarrier._bounds.width === 960 && ctx.embedCarrier._bounds.x === 100);
ok('同步渲染层全屏状态已发出', sent.length === 1 && sent[0] === false);
ok('重入守卫已释放', ctx.embedFsSyncing === false);

// 幂等：再次调用不重复复位
const syncedBefore = ctx._synced || 0;
const r2 = ctx.setEmbedFullscreen(false);
ok('重复退出全屏幂等', r2.ok === true && (ctx._synced || 0) === syncedBefore && ctx.win._calls.length === 1);

// 再进全屏再退出一轮
const r3 = ctx.setEmbedFullscreen(true);
ok('重新进入全屏正常', r3.ok === true && ctx.embedFullscreen === true && ctx.win._fs === true);
let threw2 = null;
try { onLeaveFullScreen(); } catch (e) { threw2 = e; }
ok('第二轮 ESC 退出不崩溃', !threw2 && ctx.embedFullscreen === false);

ok('版本不低于 1.25.1', (() => { const a = pkg.version.split('.').map(Number), b = [1, 25, 1]; return a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] >= b[2]))); })());

console.log('\nv1.25.1: ' + pass + '/' + (pass + fail));
if (fail) process.exit(1);
