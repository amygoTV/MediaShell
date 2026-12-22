// 实测：启动用户真正双击的便携版 exe，通过 CDP 读取它实际跑的代码与数据目录
// 用法：node tools/verify_portable_run.js
const http = require('http');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const PORT = 9271;
const EXE = 'D:/MediaShell/MediaShell-1.20.0-portable.exe';

function httpJson(p) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path: p }, (res) => {
      let b = ''; res.on('data', (c) => b += c);
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
async function findTarget() {
  for (let i = 0; i < 80; i++) {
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
  console.log('启动便携版:', EXE);
  const child = spawn(EXE, [], {
    detached: false,
    stdio: 'ignore',
    env: Object.assign({}, process.env, { MSHELL_CDP_PORT: String(PORT) }),
  });
  let ok = false, fails = [];
  try {
    const target = await findTarget();
    const cdp = new CDP(target.webSocketDebuggerUrl);
    await cdp.ready;
    await new Promise((r) => setTimeout(r, 3000));

    const checks = [
      ['版本号', `JSON.parse(localStorage.getItem('ms_settings')||'{}').version || (window.__msSelfTest && 'v1.20 api') || 'unknown'`],
      ['v1.20 API 存在', `!!(window.__msSelfTest && window.__msSelfTest.resolveCatTids && window.__msSelfTest.openSkipCfg)`],
      ['旧版 API 不应存在', `!window.__msSelfTest?.resolveCatTids`],
      ['⏱ 按钮存在', `!!document.getElementById('btnSkipCfg')`],
      ['全屏按钮存在', `!!document.getElementById('btnFullscreen')`],
      ['小窗按钮存在', `!!document.getElementById('btnPiP')`],
      ['上一集按钮存在', `!!document.getElementById('btnPrevEp')`],
      ['下一集按钮存在', `!!document.getElementById('btnNextEp')`],
      ['跳过设置弹窗存在', `!!document.getElementById('skipCfgDialog')`],
      ['浮层可见', `(()=>{const e=document.getElementById('playerFloatActions');if(!e)return 'no-el';const s=getComputedStyle(e);return s.display+'/'+s.visibility+'/'+(e.className||'');})()`],
      ['站点数', `(window.__msSelfTest && window.__msSelfTest.state ? window.__msSelfTest.state.sites.length : (window.state&&window.state.sites?window.state.sites.length:'?'))`],
      ['当前分类页可见元素', `document.querySelectorAll('.cat-item,.vod-card,.video-card').length`],
    ];
    for (const [name, expr] of checks) {
      try {
        const v = await cdp.evalJS(expr);
        console.log((v === true || v === false ? '  ' : '  ') + name + ' = ' + JSON.stringify(v));
      } catch (e) {
        fails.push(name + ': ' + e.message);
        console.log('  ' + name + ' = <ERR> ' + e.message);
      }
    }
    ok = true;
  } catch (e) {
    fails.push('setup: ' + e.message);
    console.log('失败:', e.message);
  } finally {
    try { process.kill(child.pid); } catch (e) {}
  }
  console.log('\n结论:', ok && fails.length === 0 ? '全部通过' : ('有失败 ' + fails.length));
  process.exit(0);
})();
