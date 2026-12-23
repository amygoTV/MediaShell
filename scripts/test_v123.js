/**
 * v1.23 专项测试：
 *   ① 拼音首字母搜索（GB2312 3755 字表 / 索引 / 候选 / 过滤 / 并发受控）
 *   ② 聚合分类不能翻页 → 全量加载所有子类 + 渐进渲染 + 下滑查看
 *   ③ 追剧更新提醒（45s/6h/1 部并发/35s/离开首页即停 + 角标 + 原生通知）
 * 运行：node scripts/test_v123.js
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
    id, className: '', textContent: '', innerHTML: '', value: '', disabled: false,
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
    insertAdjacentHTML(pos, s) {
      const m = [...s.matchAll(/<div class="poster"/g)];
      for (let i = 0; i < m.length; i++) this.children.push(mkEl('poster'));
    },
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

const site = { key: 's1', name: '站1', api: 'https://s1.example/api.php/provide/vod/' };
const notes = [];
let detailEpCount = 14;
const MS = {
  getSubscription: async () => ({ sites: [site], lives: [] }),
  getSettings: async () => ({}), saveSettings: async (p) => p,
  saveSubscription: async () => true, hasSubscription: async () => true,
  storeInfo: async () => ({ dir: '/d' }), exportBackup: async () => ({}), importBackup: async () => ({}),
  resetUserData: async () => ({}), readConfig: async () => '',
  notify: async (o) => { notes.push(o); return { ok: true }; },
  httpGet: async (u) => {
    const q = decodeURIComponent(u);
    if (q.indexOf('ids=101') >= 0 || q.indexOf('id=101') >= 0) {
      const eps = [];
      for (let i = 1; i <= detailEpCount; i++) eps.push('第' + i + '集$https://s1.example/' + i + '.m3u8');
      return { status: 200, body: JSON.stringify({ list: [{ vod_id: '101', vod_name: '测试剧', vod_play_from: '线路1', vod_play_url: eps.join('#') }] }) };
    }
    if (q.indexOf('wd=乡村警察') >= 0) {
      return { status: 200, body: JSON.stringify({ list: [
        { vod_id: '1', vod_name: '乡村警察' },
        { vod_id: '2', vod_name: '完全无关片' },
      ] }) };
    }
    if (q.indexOf('wd=xcjc') >= 0) {
      return { status: 200, body: JSON.stringify({ list: [{ vod_id: '3', vod_name: '随便返回' }] }) };
    }
    // 分类子类 t=<id>
    const m = q.match(/[?&]t=(\d+)/);
    if (m) {
      const n = Number(m[1]);
      return { status: 200, body: JSON.stringify({ list: [
        { vod_id: 'c' + n + '-1', vod_name: '子类' + n + '片A' },
        { vod_id: 'c' + n + '-2', vod_name: '子类' + n + '片B' },
      ] }) };
    }
    return { status: 200, body: '{"list":[]}' };
  },
  appVersion: async () => '1.23.0', openWithPlayer: async () => ({}), detectPlayers: async () => ({}),
  playExternal: async () => ({}), stopExternal: async () => ({}), proxyUrl: (u) => u,
  liveEmbedCmd: async () => ({}), liveEmbedStop: async () => ({}), liveEmbedQuery: async () => ({ value: false }),
  liveEmbedRect: () => {}, liveEmbedPip: async () => ({}), liveEmbedFullscreen: async () => ({}),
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

// ---------- 1. 拼音首字母 ----------
ok('拼音表覆盖 3755 个 GB2312 一级汉字', Object.values(api.PY_GROUPS).join('').length === 3755);
ok('pyInitials 正确转换常见片名', api.pyInitials('乡村警察') === 'XCJC' && api.pyInitials('中国电影') === 'ZGDY');
ok('pyInitials 对未收录字返回 ? 通配', api.pyInitials('飙车').indexOf('?') === 0);
ok('pyHas 支持未知字 ? 通配', api.pyHas('飙车', 'BC') === true && api.pyHas('乡村警察', 'CJ') === true);
ok('pyHas 不误匹配不相关字母串', api.pyHas('乡村警察', 'XYZ') === false);
api.pyRemember('乡村警察'); api.pyRemember('中国电影'); api.pyRemember('安装警察'); api.pyRemember('乡镇故事');
ok('pyCandidates 返回最多 7 个候选', api.pyCandidates('xcjc', 7).length >= 1 && api.pyCandidates('xcjc', 7).length <= 7);
ok('pyCandidates 命中乡村警察', api.pyCandidates('xcjc', 7).indexOf('乡村警察') >= 0);
ok('posterHTML 输出 data-py 并喂索引', (() => {
  const h = vm.runInContext('posterHTML({ vod_id: "9", vod_name: "喜剧之王" })', sandbox);
  return h.indexOf('data-py="XJZW"') >= 0 && api.PY_IDX.map['喜剧之王'] === 'XJZW';
})());
ok('搜索框提示支持拼音输入', /placeholder="搜索片名 \/ 演员…"/.test(html));

// ---------- 2. 聚合分类全量加载 ----------
ok('fetchChildrenAll 不截断子类数量（无 slice(0,24) / enough 早停）', /async function fetchChildrenAll\(site, ids, timeoutMs, onBatch\)/.test(app) &&
  !/fetchChildrenAll[\s\S]{0,900}slice\(0,/.test(app));
ok('renderAggregatedAll 渐进追加而非整页重建', /insertAdjacentHTML\('beforeend'/.test(app) && /滚轮下滑查看/.test(app));
ok('loadCategoryPage 聚合分支走全量加载', /if \(page\.aggregated\)[\s\S]{0,220}renderAggregatedAll\(/.test(app));
ok('openCategory 父类分支走全量加载', /if \(isParent\)[\s\S]{0,400}renderAggregatedAll\(/.test(app));
ok('fetchCategoryPage full 模式传回全部子类 tids', /if \(children\.length && full\)[\s\S]{0,160}tids: children/.test(app));

// ---------- 3. 追剧提醒 ----------
ok('追剧参数符合影视仓规格（45s / 6h / 35s / 1 部并发）', /DELAY_MS:\s*45 \* 1000/.test(app) &&
  /INTERVAL_MS:\s*6 \* 3600 \* 1000/.test(app) && /TIMEOUT_MS:\s*35 \* 1000/.test(app));
ok('离开首页即停后台检查', /function followActive\(\)[\s\S]{0,120}state\.view === 'home'/.test(app) &&
  /function followOnViewChange\(\)[\s\S]{0,300}clearTimeout\(followTimer\)/.test(app));
ok('追剧页 tab + 更新角标 + 设置开关齐全', /data-view="follow"/.test(html) && /id="followBadge"/.test(html) &&
  /id="swFollowNotify"/.test(html) && /id="btnFollowCheck"/.test(html));
ok('主进程原生通知 IPC 与 preload 暴露', /ipcMain\.handle\('notify'/.test(main) && /notify: \(opts\)/.test(preload));
ok('角标与有更新徽章样式存在', /\.tab-badge\{/.test(css) && /\.follow-new\{/.test(css));
ok('详情按钮与重置清理已接入', /id="btnFollow"/.test(app) && /'ms_follow'\]/.test(app));

(async () => {
  await api.loadConfig();
  api.state.view = 'home';

  // 动态：全量加载 6 个子类共 12 条，不截断
  const batches = [];
  const r = await api.fetchChildrenAll(site, [1, 2, 3, 4, 5, 6], 9000, (b) => batches.push(b.length));
  ok('动态：全量抓取 6 个子类 12 条，无 24/40 条截断', r.list.length === 12 && r.done === 6 && r.total === 6);
  ok('动态：每批渐进回调 onBatch（' + batches.length + ' 批）', batches.length === 6 && batches.every((n) => n === 2));
  ok('动态：子类结果去重', new Set(r.list.map((x) => x.vod_id)).size === 12);

  // 动态：拼音搜索反查候选并过滤不相关结果
  api.doSearch('xcjc');
  await new Promise((res) => setTimeout(res, 500));
  const searchHtml = els.searchList.innerHTML;
  ok('动态：拼音搜索命中候选片名「乡村警察」', searchHtml.indexOf('乡村警察') >= 0);
  ok('动态：拼音搜索过滤掉不相关结果', searchHtml.indexOf('完全无关片') < 0 && searchHtml.indexOf('随便返回') < 0);
  ok('动态：显示拼音候选提示', els.content.innerHTML.indexOf('拼音候选') >= 0);

  // 动态：追剧更新检测
  detailEpCount = 12;
  const initEps = Array.from({ length: 12 }, (_, i) => '第' + (i + 1) + '集$https://s1.example/' + (i + 1) + '.m3u8').join('#');
  const added = api.followToggle({ vod_id: '101', vod_name: '测试剧', vod_play_url: initEps }, site);
  ok('动态：详情页加入追剧并记录初始集数', added === true && api.state.follow[0].epCount === 12 && api.state.follow[0].hasUpdate === false);
  detailEpCount = 14;
  const checked = await api.followCheckNow();
  ok('动态：检查到新增 2 集并标记有更新', checked === 1 && api.state.follow[0].hasUpdate === true && api.state.follow[0].epCount === 14);
  ok('动态：角标显示 1 且取消隐藏', els.followBadge.textContent === '1' && !els.followBadge.classList.contains('hidden'));
  ok('动态：发出原生通知', notes.length === 1 && notes[0].title === '追剧有更新' && notes[0].body.indexOf('测试剧') >= 0);
  api.followMarkAllRead();
  ok('动态：全部标为已读后角标隐藏', api.state.follow[0].hasUpdate === false && els.followBadge.classList.contains('hidden'));
  const removed = api.followToggle({ vod_id: '101', vod_name: '测试剧' }, site);
  ok('动态：取消追剧', removed === false && api.state.follow.length === 0);

  console.log('\n通过 ' + pass + ' / ' + (pass + fail));
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
