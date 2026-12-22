// 多站端到端：逐个站点点「电视剧」，验证分类资源是否取到（v1.20 修复验证）
// 用法：node tools/e2e_cat_multi.js <cdpPort>
const http = require('http');
const PORT = parseInt(process.argv[2] || '9243', 10);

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
  for (let i = 0; i < 60; i++) {
    const ready = await c.evalJS(`!!(window.__msSelfTest && window.__msSelfTest.state.sites && window.__msSelfTest.state.sites.length)`);
    if (ready) break;
    await sleep(500);
  }
  const names = await c.evalJS(`(window.__msSelfTest.state.sites||[]).map(s=>s.name)`);
  console.log('可用站点:', names.join(' | '));

  // 硬超时验证：预算 2500ms 的请求必须按预算返回（v1.20 修的「body 卡住永不超时」）
  const to = await c.evalJS(`(async () => {
    const s = window.__msSelfTest.state.sites.find(x => /闪电影视|红牛/.test(x.name));
    const t0 = Date.now();
    let r = null;
    try { r = await window.MediaShell.httpGet(String(s.api) + '?ac=videolist&t=1&pg=1', {}, 2500); } catch (e) { return { elapsed: Date.now() - t0, err: String(e.message||e) }; }
    return { elapsed: Date.now() - t0, status: r && r.status, err: r && r.error };
  })()`);
  console.log('硬超时验证: 预算 2500ms → 实际', to.elapsed + 'ms', to.err || ('status ' + to.status), to.elapsed <= 4000 ? '✓' : '✗ 超预算');

  const targets = ['闪电影视', '红牛影视', '量子资源', '淘片采集'];
  for (const key of targets) {
    const picked = await c.evalJS(`(() => {
      const st = window.__msSelfTest.state;
      const s = st.sites.find(x => x.name.indexOf(${JSON.stringify(key)}) >= 0);
      if (!s) return 'no-site';
      st.site = s;
      st.catList = {};           // 清缓存，逼它重新拉该站分类
      st.typeMap = {};
      window.__msSelfTest.openCategory('电视剧');
      return s.name;
    })()`);
    if (picked === 'no-site') { console.log('·', key, '→ 站点不存在'); continue; }
    await sleep(26000);
    const r = await c.evalJS(`(() => ({
      posters: document.querySelectorAll('#catList .poster').length,
      empty: ((document.querySelector('#catList .empty')||{}).textContent||'').trim().slice(0,40),
      crumb: ((document.querySelector('#content .crumb')||{}).textContent||'').trim(),
      catCount: (window.__msSelfTest.state.catList[window.__msSelfTest.state.site.key]||[]).length,
      tvCat: (window.__msSelfTest.state.catList[window.__msSelfTest.state.site.key]||[]).filter(x=>/剧/.test(x.name)).map(x=>x.name+'#'+x.id).join(','),
    }))()`);
    console.log('·', picked, '→ 分类数', r.catCount, '| 剧集类:', r.tvCat || '(无)', '| 海报', r.posters, '|', r.empty || '(有内容)', '|', r.crumb);
  }
  c.ws.close();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
