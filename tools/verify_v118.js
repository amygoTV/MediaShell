// v1.18 端到端验证：用 CDP 驱动真实 Electron，确认打包版播放器库与 v1.18 接口就位
// 用法：node tools/verify_v118.js <cdpPort>
const http = require('http');
const PORT = parseInt(process.argv[2] || '9225', 10);

function httpJson(path) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path }, (res) => {
      let b = ''; res.on('data', (c) => b += c);
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
async function findTarget() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await httpJson('/json/list');
      const p = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl && !/devtools/i.test(t.url || '') && /index\.html/.test(t.url || ''));
      if (p) return p;
    } catch (e) {}
    await new Promise((r) => setTimeout(r, 600));
  }
  throw new Error('未找到主窗口 CDP target');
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
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception || {}).description);
    return r.result.value;
  }
}
(async () => {
  const t = await findTarget();
  const c = new CDP(t.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  let pass = 0, fail = 0;
  const ok = (n, v) => { if (v) { pass++; console.log('PASS  ' + n); } else { fail++; console.log('FAIL  ' + n); } };

  let libs = null;
  for (let i = 0; i < 40; i++) {
    libs = await c.evalJS(`({ hls: !!window.Hls, art: !!window.Artplayer, hlsVer: window.Hls && window.Hls.version, ensureFlv: typeof window.__ensureFlvLibs, flv: !!window.mpegts })`);
    if (libs.hls && libs.art) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  ok('Hls + Artplayer 异步加载成功', libs.hls && libs.art);
  ok('hls.js 版本为 1.7.4', libs.hlsVer === '1.7.4');
  ok('__ensureFlvLibs 已暴露', libs.ensureFlv === 'function');
  ok('mpegts.js 未在首屏预加载（保持懒加载）', libs.flv === false);

  const api = await c.evalJS(`(() => {
    const s = window.__msSelfTest || {};
    return ['siteReferer','installHlsQualitySetting','makeFlvLoader','fallbackToExternalPlayer','vodLineScore','vodLineMark']
      .filter(k => typeof s[k] !== 'function');
  })()`);
  ok('v1.18 新接口全部导出', Array.isArray(api) && api.length === 0);

  const dom = await c.evalJS(`(() => ({
    version: document.querySelector('#appVersion') ? document.querySelector('#appVersion').textContent : '',
    buttons: ['btnFullscreen','btnPiP','btnPrevEp','btnNextEp','btnSkipIntro'].filter(x => document.querySelector('#'+x)).length,
    float: !!document.querySelector('#playerFloatActions')
  }))()`);
  ok('右下角播放器按钮仍齐全', dom.float && dom.buttons === 5);
  const ver = await c.evalJS(`(async () => (window.MediaShell && MediaShell.appVersion ? await MediaShell.appVersion() : ''))()`);
  ok('应用版本 1.18.0', ver === '1.18.0' || dom.version === '1.18.0');

  console.log('\n通过 ' + pass + ' / ' + (pass + fail));
  c.ws.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
