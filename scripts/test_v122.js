/**
 * v1.22 专项测试：
 *   ① $$ 作用域参数（此前 20+ 处形如 $$('.ep', box) 的第二参数被静默忽略）
 *   ② 分类「更多」页统一分页控件（此前只有「全部资源」分支有翻页按钮）
 *   ③ 内嵌直播真全屏（父承载窗口铺满屏幕）+ 按钮移出画面
 * 运行：node scripts/test_v122.js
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
const css = read('style.css');

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}
function grab(src, sig) {
  const i = src.indexOf(sig);
  if (i < 0) return '';
  // 从签名处取到下一个顶层函数声明之前（够用即可）
  const j = src.indexOf('\nfunction ', i + sig.length);
  return src.slice(i, j < 0 ? src.length : j);
}

// ---------- 1. $$ 作用域 ----------
const dollar = grab(app, 'const $$ = (');
ok('$$ 定义接收 root 参数', /const \$\$ = \(s, root\)/.test(app));
ok('$$ 在 root 上查询（不再固定 document）', /\$\$ = \(s, root\) => Array\.from\(\(root \|\| document\)\.querySelectorAll\(s\)\)/.test(app));
{
  const sandbox = {
    document: { querySelectorAll: () => ['GLOBAL'] },
    root: { querySelectorAll: () => ['ROOT'] },
  };
  vm.createContext(sandbox);
  vm.runInContext('const $$ = (s, root) => Array.from((root || document).querySelectorAll(s));\n' +
    'var a = $$(".ep"); var b = $$(".ep", root);', sandbox);
  ok('无 root 时回落 document', sandbox.a[0] === 'GLOBAL');
  ok('有 root 时只在容器内查询', sandbox.b.length === 1 && sandbox.b[0] === 'ROOT');
}

// ---------- 2. 分类分页 ----------
ok('fetchCategoryPage 返回 pagecount/total', /async function fetchCategoryPage\(site, tid, pg, full\)/.test(app) && /pagecount: Number\(d\.pagecount/.test(app));
ok('fetchCategoryList 保持返回数组（兼容 fetchCategoryByName）', /async function fetchCategoryList\(site, tid, pg\)[\s\S]{0,160}\.list;/.test(app));
ok('子类聚合标记 aggregated 且不提供翻页（v1.23 改为全量加载下滑查看）', /aggregated: true/.test(app) && /if \(page\.aggregated\)/.test(app) && /renderAggregatedAll\(/.test(app));
ok('统一分页控件 renderCatPager', /function renderCatPager\(pager, pg, total, totalNum, note, onChange\)/.test(app));
ok('具体分类分支也调用 renderCatPager', /const note = tid == null \? '' : '分类ID '/.test(app) && /renderCatPager\(pager, pg, page\.pagecount/.test(app));
ok('翻页后回到内容区顶部', /c\.scrollTop = 0/.test(app));
ok('loadCategoryPage 不再有「只写一行说明」的无翻页分支', !/pager\.innerHTML = '<div class="muted">分类ID '/.test(app));
{
  const pager = { innerHTML: '' };
  const btns = {
    prevPage: { onclick: null },
    nextPage: { onclick: null },
  };
  const sandbox = {
    esc: (s) => String(s),
    $: (s) => btns[String(s).replace('#', '')] || null,
    pager, console,
    onChange: null,
  };
  vm.createContext(sandbox);
  vm.runInContext(grab(app, 'function renderCatPager(') + '\n' +
    'renderCatPager(pager, 2, 5, 100, "分类ID 3", (n) => { onChange = n; });', sandbox);
  ok('分页控件渲染上一页/下一页', /id="prevPage"/.test(pager.innerHTML) && /id="nextPage"/.test(pager.innerHTML));
  ok('页码与总数正确显示', /第 2 \/ 5 页 · 共 100 部/.test(pager.innerHTML) && /分类ID 3/.test(pager.innerHTML));
  ok('中间页两个按钮都可用', !/id="prevPage" disabled/.test(pager.innerHTML) && !/id="nextPage" disabled/.test(pager.innerHTML));
  ok('有 onclick 绑定且回传目标页码', typeof btns.prevPage.onclick === 'function' && typeof btns.nextPage.onclick === 'function');
  btns.prevPage.onclick(); ok('上一页 → pg-1', sandbox.onChange === 1);
  btns.nextPage.onclick(); ok('下一页 → pg+1', sandbox.onChange === 3);
  vm.runInContext('renderCatPager(pager, 1, 5, 100, "", (n) => { onChange = n; });', sandbox);
  ok('首页禁用上一页', /id="prevPage" disabled/.test(pager.innerHTML));
  vm.runInContext('renderCatPager(pager, 5, 5, 100, "", (n) => { onChange = n; });', sandbox);
  ok('末页禁用下一页', /id="nextPage" disabled/.test(pager.innerHTML));
}

// ---------- 3. 直播全屏 + 按钮移出画面 ----------
ok('主进程新增 setEmbedFullscreen', /function setEmbedFullscreen\(on\)/.test(main));
ok('承载窗口按显示器 bounds 铺满（真全屏根因）', /embedCarrier\.setBounds\(disp\.bounds\)/.test(main));
ok('主窗口一起进全屏（Esc 可退出）', /win\.setFullScreen\(true\)/.test(main));
ok('全屏时置顶承载窗口', /embedCarrier\.setAlwaysOnTop\(true, 'screen-float'\)/.test(main));
ok('注册 live-embed-fullscreen IPC', /ipcMain\.handle\('live-embed-fullscreen'/.test(main));
ok('preload 暴露 liveEmbedFullscreen', /liveEmbedFullscreen: \(on\) => ipcRenderer\.invoke\('live-embed-fullscreen'/.test(preload));
ok('preload 单例订阅全屏状态变更', /onLiveEmbedFullscreenChanged/.test(preload) && /embedFsHandler/.test(preload));
ok('渲染层改调 liveEmbedFullscreen', /MS\.liveEmbedFullscreen\(!fs\)/.test(app));
ok('不再给 mpv 子窗口发 set fullscreen（旧根因）', !/\['set', 'fullscreen'/.test(app));
ok('状态轮询改读主进程 fullscreen 字段', /info\.fullscreen != null/.test(app) && /fullscreen: embedFullscreen/.test(main));
ok('syncEmbedCarrier 全屏时不被拉回播放区', /if \(embedFullscreen\) return;  \/\/ v1\.22：全屏时承载窗口/.test(main));
ok('live-embed-rect 全屏时只记 rect 不复位', /if \(embedFullscreen\) return;[\s\S]{0,40}try \{[\s\S]{0,300}const cb = win\.getContentBounds/.test(main) || /全屏期间只记 rect/.test(main));
ok('Esc 退出由 leave-full-screen 同步', /win\.on\('leave-full-screen'/.test(main) && /live-embed-fullscreen-changed/.test(main));
ok('closeEmbed 复位全屏状态', /embedFullscreen = false;[\s\S]{0,80}embedFsBounds = null/.test(main));
ok('小窗前先退出全屏', /if \(embedFullscreen\) setEmbedFullscreen\(false\)/.test(main));
ok('播放起来不再显示画面内浮层', /const overlayOk = showOverlay\(false\)/.test(main));
ok('退出小窗也不再显示浮层', /showOverlay\(false\);\s*\/\/ v1\.22：按钮移出画面/.test(main));
ok('区外工具栏常显（模板无 off 类）', /<div class="live-tools" id="liveTools">/.test(app));
ok('区外全屏/小窗按钮仍在', /id="btnLiveFullscreen"/.test(app) && /id="btnLivePiP"/.test(app));
ok('全屏态按钮改文案', /function updateLiveFsButton\(\)/.test(app) && /退出全屏/.test(app));
ok('全屏态按钮有高亮样式', /\.mini-btn\.on\{/.test(css));
ok('Esc 兜底监听存在', /e\.key === 'Escape' && liveState\.fullscreen/.test(app));
ok('订阅主进程全屏状态变更', /MS\.onLiveEmbedFullscreenChanged/.test(app));
ok('live-embed-info 返回 fullscreen/pip', /fullscreen: embedFullscreen,   \/\/ v1\.22/.test(main) && /pip: embedPip,/.test(main));

// ---------- 4. 版本号 ----------
ok('版本不低于 1.22.0', (() => {
  const ge = (p) => {
    const m = read(p).match(/"version":\s*"(\d+)\.(\d+)\.(\d+)"/);
    return !!m && (+m[1] > 1 || (+m[1] === 1 && (+m[2] > 22 || (+m[2] === 22 && +m[3] >= 0))));
  };
  return ge('package.json') && ge('package.build.json');
})());

console.log('\n通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
