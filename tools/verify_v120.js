// v1.20 端到端验证：分类修复 / 多站合并 / 每部片独立跳过设置 / 硬超时
// 用法：node tools/verify_v120.js <cdpPort>
const http = require('http');
const PORT = parseInt(process.argv[2] || '9250', 10);

function httpJson(p) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path: p }, (res) => {
      let b = ''; res.on('data', (c) => b += c);
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
async function findTarget() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await httpJson('/json/list');
      const p = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl && /index\.html/.test(t.url || ''));
      if (p) return p;
    } catch (e) {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('未找到主窗口 target');
}
class CDP {
  constructor(url) {
    this.ws = new WebSocket(url); this.id = 0; this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', () => res());
      this.ws.addEventListener('error', () => rej(new Error('WS error')));
    });
    this.ws.addEventListener('message', (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id); this.pending.delete(m.id);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
      }
    });
  }
  send(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++this.id; this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  async evalJS(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + ((r.exceptionDetails.exception || {}).description || ''));
    return r.result.value;
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const t = await findTarget();
  const c = new CDP(t.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  let pass = 0, fail = 0;
  const ok = (n, v) => { if (v) { pass++; console.log('PASS  ' + n); } else { fail++; console.log('FAIL  ' + n); } };

  let libs = null;
  for (let i = 0; i < 40; i++) {
    libs = await c.evalJS(`({ hls: !!window.Hls, art: !!window.Artplayer, hlsVer: window.Hls && window.Hls.version })`);
    if (libs.hls && libs.art) break;
    await sleep(500);
  }
  ok('Hls + Artplayer 加载成功', libs.hls && libs.art);
  ok('hls.js 仍为 1.7.4', libs.hlsVer === '1.7.4');

  const api = await c.evalJS(`(() => {
    const s = window.__msSelfTest || {};
    return ['resolveCatTids','fetchCategoryFromOtherSites','openCategory','getSkipProfile','setSkipProfile','clearSkipProfile','openSkipCfg','applySkipCfg','resetSkipCfg']
      .filter(k => typeof s[k] !== 'function');
  })()`);
  ok('v1.20 新接口全部导出', Array.isArray(api) && api.length === 0);

  // 扁平分类站的候选展开
  const flat = await c.evalJS(`(() => {
    const T = window.__msSelfTest, st = T.state;
    const cats = [
      { id: 1, name: '电影', pid: 0 }, { id: 2, name: '电视剧', pid: 0 },
      { id: 13, name: '国产剧', pid: 0 }, { id: 15, name: '韩剧', pid: 0 },
      { id: 16, name: '日剧', pid: 0 }, { id: 17, name: '港剧', pid: 0 },
      { id: 54, name: '爽文短剧', pid: 0 }, { id: 29, name: '国产动漫', pid: 0 },
    ];
    const site = { key: '__flat__', name: '扁平站', api: 'http://x/api.php/provide/vod/' };
    st.catList.__flat__ = cats;
    const tids = T.resolveCatTids(site, '电视剧', 2);
    return { n: tids.length, has: [13,15,16,17].every(id => tids.some(x => Number(x) === id)),
             first: Number(tids[0]), noShort: !tids.some(x => Number(x) === 54), noAnime: !tids.some(x => Number(x) === 29) };
  })()`);
  ok('扁平分类站能展开出兄弟分类', flat.n >= 4 && flat.has);
  ok('父类自身排最前', flat.first === 2);
  ok('短剧/动漫不混入剧集合并', flat.noShort && flat.noAnime);

  // 每部片独立跳过设置
  const skip = await c.evalJS(`(() => {
    const T = window.__msSelfTest, st = T.state;
    st.settings = { skipIntro: 90, skipOutro: 120, skipOutroAuto: true };
    st.currentPlay = { title: '验证剧A', episodes: [{ name: '第1集' }], idx: 0 };
    localStorage.removeItem('ms_skip_profiles');
    T.setSkipProfile('验证剧A', { intro: 11, outro: 22, auto: false });
    const a = T.getSkipSettings();
    st.currentPlay = { title: '验证剧B', episodes: [{ name: '第1集' }], idx: 0 };
    const b = T.getSkipSettings();
    T.clearSkipProfile('验证剧A');
    const c2 = T.getSkipSettings();
    localStorage.removeItem('ms_skip_profiles');
    return { a, b, c: c2 };
  })()`);
  ok('单片覆盖生效', skip.a.intro === 11 && skip.a.outro === 22 && skip.a.auto === false);
  ok('其它剧不受影响', skip.b.intro === 90 && skip.b.outro === 120);
  ok('恢复全局生效', skip.c.intro === 90 && skip.c.outro === 120);

  const dom = await c.evalJS(`(() => ({
    skipCfgBtn: !!document.querySelector('#btnSkipCfg'),
    dialog: !!document.querySelector('#skipCfgDialog'),
    intro: !!document.querySelector('#skipCfgIntro'),
    outro: !!document.querySelector('#skipCfgOutro'),
    auto: !!document.querySelector('#skipCfgAuto'),
    floatBtns: ['btnPrevEp','btnNextEp','btnFullscreen','btnPiP','btnSkipCfg','btnSkipIntro'].filter(x => document.querySelector('#'+x)).length,
  }))()`);
  ok('跳过设置按钮与弹窗就位', dom.skipCfgBtn && dom.dialog && dom.intro && dom.outro && dom.auto);
  ok('右下角浮层 6 个按钮齐全', dom.floatBtns === 6);

  // 硬超时：httpGet 必须遵守预算
  const to = await c.evalJS(`(async () => {
    const T = window.__msSelfTest, st = T.state;
    const s = st.sites.find(x => /闪电影视|红牛|量子|淘片/.test(x.name)) || st.sites[0];
    if (!s) return { skip: true };
    const t0 = Date.now();
    let r = null;
    try { r = await window.MediaShell.httpGet(String(s.api) + '?ac=videolist&t=1&pg=1', {}, 2500); } catch (e) { return { elapsed: Date.now() - t0, err: 'throw' }; }
    return { elapsed: Date.now() - t0, status: r && r.status };
  })()`);
  ok('HTTP 预算被遵守（≤4s 内返回）', to.skip || to.elapsed <= 4000);

  const ver = await c.evalJS(`(async () => (window.MediaShell && MediaShell.appVersion ? await MediaShell.appVersion() : ''))()`);
  const verDom = await c.evalJS(`(document.querySelector('#appVersion') || {}).textContent || ''`);
  ok('应用版本 1.20.2', ver === '1.20.2' || verDom === '1.20.2');

  // ---------- v1.20.2：浮层按钮不被 ArtPlayer 视频层遮挡 ----------
  // 背景：.art-video-player 是 z-index:auto 的 relative，不建层叠上下文，
  // 其子层 .art-video(z=10)/.art-bottom(z=60) 会直接压过 z=8 的浮层按钮。
  await c.evalJS(`(() => {
    const p = document.getElementById('player');
    if (p) p.classList.remove('hidden');
    const st = document.getElementById('playerStage');
    if (st) st.style.minHeight = '380px';
    return true;
  })()`);
  await sleep(1500);
  const floatChk = await c.evalJS(`(() => {
    const ids = ['btnPrevEp','btnSkipCfg','btnNextEp','btnFullscreen','btnPiP'];
    const out = { z: null, op: null, covered: [], missing: [] };
    const fa = document.getElementById('playerFloatActions');
    if (!fa) return { err: 'no #playerFloatActions' };
    const cs = getComputedStyle(fa);
    out.z = parseInt(cs.zIndex, 10);
    out.op = parseFloat(cs.opacity);
    for (const id of ids) {
      const el = document.getElementById(id);
      if (!el) { out.missing.push(id); continue; }
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      const okHit = top && (top.id === id || el.contains(top));
      if (!okHit) out.covered.push(id + '->' + (top ? (top.id || top.className || top.tagName) : 'null'));
    }
    return out;
  })()`);
  ok('浮层按钮 z-index ≥ 150（须高于 ArtPlayer .art-video z=10 / .art-bottom z=60）', floatChk.z >= 150);
  ok('浮层按钮静止态 opacity ≥ 0.6（原为 .25，几乎隐形）', floatChk.op >= 0.6);
  ok('浮层按钮无遮挡（未被 ArtPlayer 盖住）', !floatChk.err && floatChk.covered.length === 0);
  ok('六个浮层按钮齐全（含单片跳过设置）', !floatChk.err && floatChk.missing.length === 0);

  console.log('\n通过 ' + pass + ' / ' + (pass + fail));
  c.ws.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
