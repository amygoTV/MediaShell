/**
 * v1.20 专项测试：分类通用候选展开 / 自动换站 / 每部片独立跳过设置
 * 运行：node scripts/test_v120.js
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
const MS = {
  getSubscription: async () => null, getSettings: async () => ({}),
  saveSettings: async (p) => p, saveSubscription: async () => true, hasSubscription: async () => false,
  storeInfo: async () => ({ dir: '/data' }), exportBackup: async () => ({}), importBackup: async () => ({}),
  resetUserData: async () => ({}), httpGet: async () => ({ status: 200, body: '{}' }), readConfig: async () => '',
  appVersion: async () => '1.20.1',
  openWithPlayer: async () => ({}),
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
const ST = () => API().state;
let pass = 0, fail = 0;
function ok(name, cond) { if (cond) { pass++; console.log('PASS  ' + name); } else { fail++; console.log('FAIL  ' + name); } }

// ---------- 1. 扁平分类站的通用候选展开 ----------
// 复刻实测「闪电影视」结构：59 个分类全是顶级，电视剧(2) 与 国产剧(13)/韩剧(15) 同级
const flatCats = [
  { id: 1, name: '电影', pid: 0 },
  { id: 2, name: '电视剧', pid: 0 },
  { id: 3, name: '综艺', pid: 0 },
  { id: 4, name: '动漫', pid: 0 },
  { id: 6, name: '动作片', pid: 0 },
  { id: 7, name: '喜剧片', pid: 0 },
  { id: 13, name: '国产剧', pid: 0 },
  { id: 14, name: '欧美剧', pid: 0 },
  { id: 15, name: '韩剧', pid: 0 },
  { id: 16, name: '日剧', pid: 0 },
  { id: 17, name: '港剧', pid: 0 },
  { id: 18, name: '台剧', pid: 0 },
  { id: 19, name: '泰剧', pid: 0 },
  { id: 23, name: '海外剧', pid: 0 },
  { id: 29, name: '国产动漫', pid: 0 },
  { id: 54, name: '爽文短剧', pid: 0 },
];
const flatSite = { key: 'flat', name: '闪电影视', api: 'http://sdzyapi.com/api.php/provide/vod/' };
ST().catList = { flat: flatCats };

const tids = API().resolveCatTids(flatSite, '电视剧', 2);
ok('扁平站：电视剧能展开到兄弟分类', tids.length >= 6);
ok('扁平站：包含国产剧/韩剧/日剧', [13, 15, 16].every((id) => tids.some((x) => Number(x) === id)));
ok('扁平站：父类自身排在最前', Number(tids[0]) === 2);
ok('扁平站：不含动作片等电影类', !tids.some((x) => Number(x) === 6));
ok('扁平站：短剧不混入剧集聚合', !tids.some((x) => Number(x) === 54));
ok('扁平站：动漫不混入剧集聚合', !tids.some((x) => Number(x) === 29));

// 有真实父子结构的老站也要能用
const nestedCats = [
  { id: 1, name: '电影', pid: 0 },
  { id: 2, name: '连续剧', pid: 0 },
  { id: 12, name: '国产剧', pid: 2 },
  { id: 21, name: '内地剧', pid: 12 },
  { id: 15, name: '韩剧', pid: 2 },
];
const nestedSite = { key: 'nested', name: '红牛影视', api: 'https://www.hongniuzy2.com/api.php/provide/vod/' };
ST().catList.nested = nestedCats;
const ntids = API().resolveCatTids(nestedSite, '连续剧', 2);
ok('嵌套站：能取到直系子类', ntids.some((x) => Number(x) === 12));
ok('嵌套站：能取到孙类', ntids.some((x) => Number(x) === 21));
ok('嵌套站：能取到同语义兄弟', ntids.some((x) => Number(x) === 15));

// ---------- 2. 每部片独立的跳过设置 ----------
localStorageStub.removeItem('ms_skip_profiles');
ST().settings = { skipIntro: 90, skipOutro: 120, skipOutroAuto: true };
ST().currentPlay = { title: '测试剧A', episodes: [{ name: '第1集' }], idx: 0 };
let eff = API().getSkipSettings();
ok('默认沿用全局设置', eff.intro === 90 && eff.outro === 120 && eff.auto === true);

API().setSkipProfile('测试剧A', { intro: 12, outro: 30, auto: false });
eff = API().getSkipSettings();
ok('单片覆盖生效（片头 12s）', eff.intro === 12);
ok('单片覆盖生效（片尾 30s）', eff.outro === 30);
ok('单片覆盖生效（关闭自适应）', eff.auto === false);
ok('单片设置已落盘', !!JSON.parse(localStorageStub.getItem('ms_skip_profiles'))['测试剧A']);

ok('自适应被单片关掉后按固定值', API().effectiveOutro(180) === 30);
ST().currentPlay = { title: '测试剧B', episodes: [{ name: '第1集' }], idx: 0 };
eff = API().getSkipSettings();
ok('另一部剧不受影响', eff.intro === 90 && eff.outro === 120 && eff.auto === true);

API().setSkipProfile('测试剧A', { outro: null });
ST().currentPlay = { title: '测试剧A', episodes: [{ name: '第1集' }], idx: 0 };
eff = API().getSkipSettings();
ok('字段置 null 表示沿用全局', eff.outro === 120 && eff.intro === 12);

API().clearSkipProfile('测试剧A');
eff = API().getSkipSettings();
ok('恢复全局后完全回到全局值', eff.intro === 90 && eff.outro === 120);

// ---------- 3. 面板 UI ----------
ok('播放器浮层有跳过设置按钮', /id="btnSkipCfg"/.test(html));
ok('有跳过设置弹窗', /id="skipCfgDialog"/.test(html));
ok('弹窗含片头/片尾输入与自适应开关', /id="skipCfgIntro"/.test(html) && /id="skipCfgOutro"/.test(html) && /id="skipCfgAuto"/.test(html));
ok('弹窗有应用/恢复/关闭三个动作', /id="skipCfgApply"/.test(html) && /id="skipCfgReset"/.test(html) && /id="skipCfgClose"/.test(html));

ST().currentPlay = { title: '测试剧C', episodes: [{ name: '第2集' }], idx: 0, epName: '第2集' };
API().openSkipCfg();
ok('打开面板会预填当前生效值', els['skipCfgIntro'].value === 90 && els['skipCfgOutro'].value === 120);
ok('面板标题带片名', /测试剧C/.test(String(els['skipCfgTitle'].textContent)));
els['skipCfgIntro'].value = '8';
els['skipCfgOutro'].value = '20';
els['skipCfgAuto'].checked = false;
API().applySkipCfg();
eff = API().getSkipSettings();
ok('面板应用后立即生效', eff.intro === 8 && eff.outro === 20 && eff.auto === false);
ok('应用后按钮标记为已单独设定', /✎/.test(String(els['btnSkipCfg'].textContent)));
API().resetSkipCfg();
eff = API().getSkipSettings();
ok('恢复全局按钮可用', eff.intro === 90 && eff.outro === 120);

// ---------- 4. 分类空自动换站 ----------
ok('存在自动换站函数', typeof API().fetchCategoryFromOtherSites === 'function');
const catFn = appSrc.slice(appSrc.indexOf('async function openCategory('), appSrc.indexOf('async function loadCategoryPage('));
ok('openCategory 空结果时触发换站', /fetchCategoryFromOtherSites/.test(catFn));
ok('换站后有明确提示', /已合并/.test(catFn));
const swapFn = appSrc.slice(appSrc.indexOf('async function fetchCategoryFromOtherSites('), appSrc.indexOf('async function openCategory('));
ok('换站跳过休息中的站', /benchResting/.test(swapFn));
ok('换站并发受限（不一次打爆所有站）', /Math\.min\(3,/.test(swapFn));
ok('多站结果合并去重并标记来源站', /__siteKey = s\.key/.test(swapFn) && /seen\.has\(k\)/.test(swapFn));
ok('合并最多 3 个站', /used\.length < 3/.test(swapFn));
ok('分类结果有 5 分钟内存缓存', /CAT_CACHE_TTL = 5 \* 60 \* 1000/.test(appSrc) && /catCachePut\(/.test(appSrc));
ok('聚合候选收敛到前 8 个', /tids\.slice\(0, 8\)/.test(appSrc));
ok('httpGet 有硬墙钟超时（body 卡住也会超时）', /armHard\(left\)/.test(fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8')));

// ---------- 5. 静态接线 ----------
ok('resolveCatTids 四路候选齐全', /真实子孙链/.test(appSrc) && /语义表精确名/.test(appSrc) && /启发式兄弟/.test(appSrc) && /兜底/.test(appSrc));
ok('PARENT_GROUPS 补了「电视剧」', /parent: '电视剧'/.test(appSrc));
ok('fetchCategoryList 改用通用候选', /resolveCatTids\(site, catName/.test(appSrc));
// v1.22：原来写死 === 1.20.2，后续版本每次升级都会误报 FAIL；改为「不低于」
const pkgVer = (fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8').match(/"version":\s*"(\d+)\.(\d+)\.(\d+)"/) || []).slice(1).map(Number);
ok('版本不低于 1.20.2', pkgVer.length === 3 && (pkgVer[0] * 10000 + pkgVer[1] * 100 + pkgVer[2]) >= 12002);

// ---------- 6. v1.20.1 数据目录解析（便携版不落 %TEMP%） ----------
const mainSrc1201 = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
ok('数据目录用 NSIS 注入的 PORTABLE_EXECUTABLE_FILE', /PORTABLE_EXECUTABLE_FILE/.test(mainSrc1201));
ok('便携版不再误用 process.execPath 当 exe 同级', /resolveDataDir\(\)/.test(mainSrc1201) && /function resolveDataDir/.test(mainSrc1201));
ok('数据目录有候选链（exe 同级 → D 盘共享 → 新建）', /D:\\\\MediaShell\\\\userdata/.test(mainSrc1201));
ok('存在数据目录单元测试', fs.existsSync(path.join(ROOT, 'scripts', 'test_datadir_v1201.js')));

// ---------- 7. v1.20.2 浮层按钮可见性（静止态不能是隐形） ----------
const cssSrc = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const floatRule = (cssSrc.match(/\.player-float-actions\{[^}]*\}/) || [''])[0];
const floatOpacity = parseFloat((floatRule.match(/opacity:\s*([\d.]+)/) || [0, '0'])[1]);
ok('浮层按钮静止态 opacity ≥ 0.6（v1.20.2 修：原为 .25，用户看不到）', floatOpacity >= 0.6);
ok('浮层按钮有 drop-shadow 提升对比', /drop-shadow/.test(floatRule));
// v1.20.2 关键：ArtPlayer 的 .art-video(z=10)/.art-bottom(z=60) 会盖住 z=8 的按钮
const floatZ = parseInt((floatRule.match(/z-index:\s*(\d+)/) || [0, '0'])[1], 10);
ok('浮层按钮 z-index 高于 ArtPlayer 内层（≥150，原为 8 被视频盖住）', floatZ >= 150);
ok('单片跳过按钮带高亮类 pf-cfg', /btnSkipCfg[^>]*pf-cfg/.test(htmlSrc));
ok('跳过设置按钮有醒目配色', /\.pf-btn\.pf-cfg\{/.test(cssSrc));
ok('上/下集、全屏、小窗按钮齐全', /btnPrevEp/.test(htmlSrc) && /btnNextEp/.test(htmlSrc) && /btnFullscreen/.test(htmlSrc) && /btnPiP/.test(htmlSrc));

console.log('\n通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
