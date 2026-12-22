// 查 ArtPlayer 的层叠关系：谁盖住了浮层按钮
// 用法：node tools/probe_zindex.js <cdpPort>
const http = require('http');
const PORT = parseInt(process.argv[2] || '9286', 10);
function httpJson(p) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path: p }, (res) => {
      let b = ''; res.on('data', (c) => b += c);
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
async function findTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await httpJson('/json/list');
      const p = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl && /index\.html/.test(t.url || ''));
      if (p) return p;
    } catch (e) {}
    await new Promise((r) => setTimeout(r, 400));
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

  const dump = await c.evalJS(`(() => {
    const rows = [];
    const stage = document.getElementById('playerStage');
    if (!stage) return { err: 'no stage' };
    // 遍历 stage 下所有元素，打印 position/z-index/尺寸
    const walk = (el, depth) => {
      const cs = getComputedStyle(el);
      rows.push({
        d: depth,
        id: el.id || '',
        cls: (el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '').toString().slice(0, 50),
        pos: cs.position, z: cs.zIndex, of: cs.overflow,
        r: (() => { const b = el.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; })(),
      });
      if (depth < 3) {
        for (const ch of el.children) walk(ch, depth + 1);
      }
    };
    walk(stage, 0);
    // 按钮位置的最顶层元素
    const fa = document.getElementById('playerFloatActions');
    const b = fa.getBoundingClientRect();
    const top = document.elementFromPoint(b.left + b.width/2, b.top + b.height/2);
    const chain = [];
    let e = top;
    while (e && e !== document.documentElement) {
      const cs = getComputedStyle(e);
      chain.push({ id: e.id || '', cls: (e.className||'').toString().slice(0,40), pos: cs.position, z: cs.zIndex });
      e = e.parentElement;
    }
    return { rows, hitChain: chain };
  })()`);
  console.log('=== playerStage 子树 ===');
  for (const r of dump.rows) {
    console.log('  '.repeat(r.d) + `[${r.pos} z=${r.z} of=${r.of}] #${r.id} .${r.cls} rect=${JSON.stringify(r.r)}`);
  }
  console.log('=== 命中点元素链（最顶层→根） ===');
  for (const c2 of dump.hitChain) console.log(`   ${c2.pos} z=${c2.z}  #${c2.id} .${c2.cls}`);
  process.exit(0);
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
