// 运行时诊断：读取真实 Electron 里的配置、站点、bench 状态与播放器浮层样式
// 用法：node tools/diag.js <cdpPort>
const http = require('http');
const PORT = parseInt(process.argv[2] || '9231', 10);
function httpJson(path) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path }, (res) => {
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
(async () => {
  const t = await findTarget();
  const c = new CDP(t.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');

  // 等 loadConfig 完成（订阅是异步读取的，立刻读会是 0 站）
  let siteCount = 0;
  for (let i = 0; i < 40; i++) {
    siteCount = await c.evalJS(`(window.__msSelfTest && window.__msSelfTest.state.sites ? window.__msSelfTest.state.sites.length : 0)`);
    if (siteCount > 0) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  console.log('等待订阅加载…站点数 =', siteCount);

  const info = await c.evalJS(`(async () => {
    const s = window.__msSelfTest || {};
    const st = s.state || {};
    const safe = (fn, d) => { try { const v = fn(); return v === undefined ? d : v; } catch (e) { return 'ERR:' + e.message; } };
    let dir = '';
    try { dir = (await window.MediaShell.storeInfo()).dir; } catch (e) { dir = 'ERR:' + e.message; }
    return {
      dir,
      settings: st.settings,
      sites: (st.sites || []).map(x => ({ key: x.key, name: x.name, api: x.api })),
      siteCount: (st.sites || []).length,
      bench: {
        failed: safe(() => s.benchFailed()),
        active: safe(() => s.benchActive()),
        remaining: safe(() => s.benchRemaining()),
      },
      lsKeys: Object.keys(localStorage),
    };
  })()`);
  console.log('数据目录:', info.dir);
  console.log('设置:', JSON.stringify(info.settings));
  console.log('站点数:', info.siteCount);
  console.log('站点:', JSON.stringify(info.sites, null, 1).slice(0, 1500));
  console.log('bench:', JSON.stringify(info.bench));
  console.log('localStorage keys:', info.lsKeys.join(', '));

  const floatInfo = await c.evalJS(`(() => {
    const stage = document.querySelector('#playerStage');
    const fl = document.querySelector('#playerFloatActions');
    const buf = document.querySelector('#playerBuffering');
    const art = document.querySelector('#artContainer');
    const g = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
      return { display: s.display, opacity: s.opacity, visibility: s.visibility, zIndex: s.zIndex,
               rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] }; };
    // 谁盖在浮层中心点上
    const probe = document.elementFromPoint;
    let hit = null;
    if (fl) { const r = fl.getBoundingClientRect();
      if (r.width) { const el = probe(document, r.left + 10, r.top + r.height/2); hit = el ? (el.id || el.className || el.tagName) : null; } }
    return { stage: g(stage), float: g(fl), buf: g(buf), bufHidden: buf ? buf.classList.contains('hidden') : null, art: g(art), hitAtFloat: hit,
             buttons: ['btnFullscreen','btnPiP','btnPrevEp','btnNextEp','btnSkipIntro'].map(id => { const e = document.getElementById(id); return id + ':' + (e ? (e.offsetParent ? 'vis' : 'hidden') : 'missing'); }) };
  })()`);
  console.log('播放器浮层:', JSON.stringify(floatInfo, null, 1));
  c.ws.close();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
