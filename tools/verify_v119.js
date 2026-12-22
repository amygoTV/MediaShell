// v1.19 端到端验证：CDP 驱动真实 Electron，确认播放偏好记忆 / 缓冲提示 / 片尾自适应在打包版就位
// 用法：node tools/verify_v119.js <cdpPort>
const http = require('http');
const PORT = parseInt(process.argv[2] || '9227', 10);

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
    libs = await c.evalJS(`({ hls: !!window.Hls, art: !!window.Artplayer, hlsVer: window.Hls && window.Hls.version, flv: !!window.mpegts })`);
    if (libs.hls && libs.art) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  ok('Hls + Artplayer 异步加载成功', libs.hls && libs.art);
  ok('hls.js 仍为 1.7.4（v1.18 回归）', libs.hlsVer === '1.7.4');
  ok('mpegts.js 首屏仍未预加载', libs.flv === false);

  const api = await c.evalJS(`(() => {
    const s = window.__msSelfTest || {};
    return ['getPlayPrefs','savePlayPrefs','applyPlayPrefs','bindPlayPrefsRecorder','showBuffering','bindBufferingHint','effectiveOutro']
      .filter(k => typeof s[k] !== 'function');
  })()`);
  ok('v1.19 新接口全部导出', Array.isArray(api) && api.length === 0);

  const dom = await c.evalJS(`(() => {
    const b = document.querySelector('#playerBuffering');
    const sw = document.querySelector('#swOutroAuto');
    return {
      buffering: !!b, hidden: b ? b.classList.contains('hidden') : false,
      pointerNone: b ? getComputedStyle(b).pointerEvents === 'none' : false,
      autoSwitch: !!sw, autoChecked: sw ? sw.checked : false,
      buttons: ['btnFullscreen','btnPiP','btnPrevEp','btnNextEp','btnSkipIntro'].filter(x => document.querySelector('#'+x)).length
    };
  })()`);
  ok('缓冲提示 DOM 就位且默认隐藏', dom.buffering && dom.hidden);
  ok('缓冲层 pointer-events:none 不挡按钮', dom.pointerNone);
  ok('片尾自适应开关存在且默认开', dom.autoSwitch && dom.autoChecked);
  ok('右下角播放器按钮仍齐全', dom.buttons === 5);

  const prefs = await c.evalJS(`(() => {
    const s = window.__msSelfTest;
    localStorage.removeItem('ms_play_prefs');
    const d = s.getPlayPrefs();
    s.savePlayPrefs({ volume: 0.35, muted: false, rate: 1.5 });
    const v = document.createElement('video');
    s.applyPlayPrefs(v);
    return { defVolume: d.volume, defRate: d.rate, vol: v.volume, rate: v.playbackRate,
             saved: JSON.parse(localStorage.getItem('ms_play_prefs') || '{}') };
  })()`);
  ok('偏好默认值正确', prefs.defVolume === 1 && prefs.defRate === 1);
  ok('偏好写盘并恢复到真实 video 元素', prefs.vol === 0.35 && prefs.rate === 1.5 && prefs.saved.rate === 1.5);

  const outro = await c.evalJS(`(() => {
    const s = window.__msSelfTest, st = s.state;
    const old = st.settings;
    st.settings = {};
    const r = { long: s.effectiveOutro(2700), mid: s.effectiveOutro(600), short: s.effectiveOutro(180) };
    st.settings = { skipOutroAuto: false };
    r.disabled = s.effectiveOutro(180);
    st.settings = old;
    return r;
  })()`);
  ok('片尾自适应在真实环境按片长计算', outro.long === 120 && outro.mid === 48 && outro.short === 15 && outro.disabled === 120);

  const buf = await c.evalJS(`(() => {
    const s = window.__msSelfTest, el = document.querySelector('#playerBuffering');
    s.showBuffering(true); const on = !el.classList.contains('hidden');
    s.showBuffering(false); const off = el.classList.contains('hidden');
    return { on, off };
  })()`);
  ok('缓冲提示可显示/隐藏', buf.on && buf.off);

  const ver = await c.evalJS(`(async () => (window.MediaShell && MediaShell.appVersion ? await MediaShell.appVersion() : ''))()`);
  const verDom = await c.evalJS(`(document.querySelector('#appVersion') || {}).textContent || ''`);
  ok('应用版本 1.19.0', ver === '1.19.0' || verDom === '1.19.0');

  // 清掉测试写入的偏好，避免污染真实用户数据（打包版与 D 盘版共用同一 appData）
  await c.evalJS(`localStorage.removeItem('ms_play_prefs'); true`);

  console.log('\n通过 ' + pass + ' / ' + (pass + fail));
  c.ws.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
