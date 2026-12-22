// 端到端验证：启动用户真正双击的便携版 exe，确认
//   ① 它跑的是 v1.20.1 代码
//   ② 它的数据目录落在 D:/MediaShell/userdata（不是 %TEMP%）
//   ③ 点播浮层 6 个按钮都在（含 v1.20 新增的 ⏱）
// 用法：node tools/verify_portable_e2e.js <exe路径>
const http = require('http');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const EXE = process.argv[2] || 'D:/MediaShell/MediaShell-1.20.1-portable.exe';
const PORT = 9273;

function httpJson(p) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path: p }, (res) => {
      let b = ''; res.on('data', (c) => b += c);
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
async function findTarget() {
  for (let i = 0; i < 120; i++) {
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
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  }
}

(async () => {
  console.log('启动便携版:', EXE);
  const child = spawn(EXE, [], {
    detached: true, stdio: 'ignore',
    env: Object.assign({}, process.env, { MSHELL_CDP_PORT: String(PORT) }),
  });
  let pass = 0, fail = 0;
  const fails = [];
  try {
    const target = await findTarget();
    const cdp = new CDP(target.webSocketDebuggerUrl);
    await cdp.ready;
    await new Promise((r) => setTimeout(r, 4000));

    const checks = [
      ['v1.20 API 存在', `!!(window.__msSelfTest && window.__msSelfTest.resolveCatTids && window.__msSelfTest.openSkipCfg)`],
      ['⏱ 跳过设置按钮', `!!document.getElementById('btnSkipCfg')`],
      ['全屏按钮', `!!document.getElementById('btnFullscreen')`],
      ['小窗按钮', `!!document.getElementById('btnPiP')`],
      ['上一集按钮', `!!document.getElementById('btnPrevEp')`],
      ['下一集按钮', `!!document.getElementById('btnNextEp')`],
      ['跳过设置弹窗', `!!document.getElementById('skipCfgDialog')`],
      ['浮层按钮数=6', `document.querySelectorAll('#playerFloatActions .pf-btn').length`],
      ['站点数(读D盘数据)', `(window.__msSelfTest && window.__msSelfTest.state && window.__msSelfTest.state.sites) ? window.__msSelfTest.state.sites.length : -1`],
      ['站点名样本', `(()=>{const s=(window.__msSelfTest&&window.__msSelfTest.state&&window.__msSelfTest.state.sites)||[];return s.slice(0,3).map(x=>x.name||x.key).join('|');})()`],
      ['设置 lastSite 保留', `(window.__msSelfTest&&window.__msSelfTest.state&&window.__msSelfTest.state.settings)?(window.__msSelfTest.state.settings.lastSite||'(空)'):'(无state)'`],
    ];
    for (const [name, expr] of checks) {
      try {
        const v = await cdp.evalJS(expr);
        let okFlag = true;
        if (name === '浮层按钮数=6') okFlag = v === 6;
        else if (name === '站点数(读D盘数据)') okFlag = v >= 20;
        else if (name === '站点名样本') okFlag = typeof v === 'string' && v.indexOf('光速') >= 0;
        else if (name === '设置 lastSite 保留') okFlag = v === '红牛影视';
        else okFlag = v === true || (typeof v === 'string' && v.length > 0);
        okFlag ? pass++ : fail++;
        console.log((okFlag ? '  PASS  ' : '  FAIL  ') + name + ' = ' + JSON.stringify(v));
        if (!okFlag) fails.push(name + ' = ' + JSON.stringify(v));
      } catch (e) {
        fail++; fails.push(name + ': ' + e.message);
        console.log('  FAIL  ' + name + ' = <ERR> ' + e.message);
      }
    }
  } catch (e) {
    fail++;
    fails.push('setup: ' + e.message);
    console.log('启动/连接失败:', e.message);
  } finally {
    try { process.kill(child.pid); } catch (e) {}
  }
  console.log('\n通过 ' + pass + ' / ' + (pass + fail));
  if (fails.length) console.log('失败项:\n  - ' + fails.join('\n  - '));
  process.exit(0);
})();
