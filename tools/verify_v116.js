// v1.16 端到端验证：用 CDP 驱动真实 Electron，检查播放器库异步加载 + 右下角按钮 DOM/样式
// 用法：node tools/verify_v116.js <cdpPort>
const http = require('http');
const PORT = parseInt(process.argv[2] || '9224', 10);

function httpJson(path) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path }, (res) => {
      let b = ''; res.on('data', (c) => b += c);
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
async function findTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await httpJson('/json/list');
      const p = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl && !/devtools/i.test(t.url || '') && /index\.html/.test(t.url || ''));
      if (p) return p;
    } catch (e) {}
    await new Promise((r) => setTimeout(r, 700));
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

  // 等库异步加载完成（最多 15s）
  let libs = null;
  for (let i = 0; i < 30; i++) {
    libs = await c.evalJS(`({ hls: !!window.Hls, art: !!window.Artplayer, ensure: typeof window.__ensurePlayerLibs })`);
    if (libs.hls && libs.art) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  ok('播放器库异步加载成功（Hls + Artplayer）', libs.hls && libs.art);
  ok('__ensurePlayerLibs 已暴露', libs.ensure === 'function');

  // 右下角浮层 DOM 与样式
  const dom = await c.evalJS(`(() => {
    const f = document.querySelector('#playerFloatActions');
    if (!f) return { exists: false };
    const cs = getComputedStyle(f);
    const ids = ['btnFullscreen','btnPiP','btnPrevEp','btnNextEp','btnSkipIntro'].filter(x => document.querySelector('#'+x));
    return { exists: true, position: cs.position, right: cs.right, bottom: cs.bottom,
      zIndex: cs.zIndex, buttons: ids, skipHidden: document.querySelector('#btnSkipIntro').classList.contains('hidden') };
  })()`);
  ok('右下角浮层存在', dom.exists);
  ok('浮层绝对定位在画面右下角', dom.position === 'absolute' && dom.right === '14px');
  ok('5 个控制按钮齐全', dom.buttons && dom.buttons.length === 5);
  ok('跳过片头按钮默认隐藏', dom.skipHidden === true);

  // 旧底部工具栏已移除（无重复 id）
  const dup = await c.evalJS(`({ tools: !!document.querySelector('#playerTools'),
    fsCount: document.querySelectorAll('#btnFullscreen').length,
    pipCount: document.querySelectorAll('#btnPiP').length })`);
  ok('旧 player-tools 已移除', !dup.tools);
  ok('全屏/小窗按钮 id 唯一（各 1 个）', dup.fsCount === 1 && dup.pipCount === 1);

  // 空壳模式下 openPlayer 仍可调用（DOM 层面验证按钮状态）
  const play = await c.evalJS(`(() => {
    const T = window.__msSelfTest;
    if (!T) return { err: 'no selftest hook' };
    const eps = [{name:'第1集',url:'http://x/1.m3u8'},{name:'第2集',url:'http://x/2.m3u8'}];
    T.openPlayer('测试剧', eps, 0, {});
    return { prevDisabled: document.querySelector('#btnPrevEp').disabled,
      nextDisabled: document.querySelector('#btnNextEp').disabled,
      title: document.querySelector('#playerTitle').textContent };
  })()`);
  ok('openPlayer 后上一集按钮禁用', play.prevDisabled === true);
  ok('openPlayer 后下一集按钮可用', play.nextDisabled === false);
  ok('标题含集名', /第1集/.test(play.title || ''));

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  c.ws.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERR', e.message); process.exit(2); });
