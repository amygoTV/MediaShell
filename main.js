'use strict';
// 启动诊断（仅自检/排障时启用，不影响正常功能）
try {
  if (process.env.MSHELL_SELFTEST === '1' || process.argv.join(' ').indexOf('selftest') >= 0) {
    require('fs').writeFileSync(
      (process.env.MSHELL_DATA || 'D:/') .replace(/[\\/]+$/, '') + '/_ms_diag.txt',
      'argv=' + JSON.stringify(process.argv) + '\nenv.SELFTEST=' + process.env.MSHELL_SELFTEST + '\n',
      'utf8');
  }
} catch (e) {}
const { app, BrowserWindow, ipcMain, shell, dialog, session, Menu, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const { spawn, spawnSync } = require('child_process');
const { URL } = require('url');
const zlib = require('zlib');
const { UserStore } = require('./user-store');

// v1.13.7：自动化测试钩子。
// MSHELL_CDP_PORT=9222 时开启 Chromium 远程调试端口，可用 CDP 驱动真实应用做
// 端到端验证（进入直播页、触发播放、读浮层状态）。默认不开启，不影响正常用户。
try {
  const cdp = parseInt(process.env.MSHELL_CDP_PORT || '', 10);
  if (cdp > 0) {
    app.commandLine.appendSwitch('remote-debugging-port', String(cdp));
    app.commandLine.appendSwitch('remote-allow-origins', '*');
  }
} catch (e) {}

// ---- 直播播放性能优化：开启 Chromium 硬件解码/GPU 合成 -------------------
// 手机端直播不卡而电脑卡，多因 Electron 默认未开启硬解、HLS 走 JS 软解。
for (const sw of [
  'enable-gpu', 'enable-gpu-rasterization', 'enable-zero-copy',
  'ignore-gpu-blocklist', 'enable-accelerated-video-decode',
]) { try { app.commandLine.appendSwitch(sw); } catch (e) {} }
try {
  app.commandLine.appendSwitch(
    'enable-features',
    'CanvasOopRasterization,PlatformHEVCDecoderSupport,UseSkiaRenderer'
  );
} catch (e) {}

const APP_DIR = __dirname;
// 持久化数据目录：单文件 EXE 每次解压到临时目录，因此允许用 MSHELL_DATA 环境变量固定到 D 盘；
// 目录版则默认用 APP_DIR 上两级的 userdata。绝不写 %APPDATA%(C 盘)。
//
// v1.20.1 修正（关键）：便携版（NSIS portable）会把整个应用解压到
//   %TEMP%\MediaShellData\  再从那里启动应用，因此 **process.execPath 指向的是
//   临时解压副本，不是用户双击的那个 exe**。v1.20 误用 path.dirname(process.execPath)
//   当作「exe 同级目录」，于是便携版的数据目录落到 %TEMP%\MediaShellData\userdata ——
//   每次启动都是全新空目录（订阅/设置/历史全丢），而 exe 同级目录根本没有 userdata。
//   NSIS 本身已经注入了正确路径：PORTABLE_EXECUTABLE_FILE = 用户真正双击的 exe 完整路径，
//   PORTABLE_EXECUTABLE_DIR = 该 exe 所在目录。优先用它们，回退到 process.execPath。
const PORTABLE_EXE_FILE = process.env.PORTABLE_EXECUTABLE_FILE || '';
const PORTABLE_EXE_DIR = process.env.PORTABLE_EXECUTABLE_DIR || '';
const IS_PORTABLE = !!(PORTABLE_EXE_FILE || PORTABLE_EXE_DIR);
const EXE_DIR = PORTABLE_EXE_FILE
  ? path.dirname(PORTABLE_EXE_FILE)
  : (PORTABLE_EXE_DIR || path.dirname(process.execPath));
// v1.21：目录可写性探测。便携版可能被放到只读目录、U 盘或 Program Files，
// 写不进去时退回 %LOCALAPPDATA%\MediaShell，至少保证应用能启动并保存配置。
function ensureWritableDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, '.ms-write-test');
    fs.writeFileSync(probe, '1');
    fs.unlinkSync(probe);
    return true;
  } catch (e) { return false; }
}
function localAppDataDir() {
  return path.join(
    process.env.LOCALAPPDATA || process.env.APPDATA || process.env.TEMP || '.',
    'MediaShell'
  );
}
// v1.21：便携版的数据目录必须跟着 exe 走。
// 旧逻辑会回落到 D:\MediaShell\userdata —— 本机恰好有这份部署，所以便携版
// 「看起来正常」；拷到别的电脑没有这个目录，启动就是空壳（无订阅/无设置），
// 这才是「便携版换机不能用」的根因。现在便携版绝不借用本机固定路径。
function resolveDataDir() {
  if (process.env.MSHELL_DATA) return process.env.MSHELL_DATA;
  if (!app.isPackaged) return path.join(APP_DIR, '..', '..', 'userdata');
  const sibling = path.join(EXE_DIR, 'userdata');
  if (IS_PORTABLE) {
    if (ensureWritableDir(sibling)) return sibling;
    const fallback = localAppDataDir();
    if (ensureWritableDir(fallback)) return fallback;
    return sibling;
  }
  // 目录版：exe 同级 userdata 优先；旧部署兼容 D:\MediaShell\userdata。
  if (ensureWritableDir(sibling)) return sibling;
  const shared = 'D:\\MediaShell\\userdata';
  try {
    if (fs.existsSync(shared) && fs.statSync(shared).isDirectory()) return shared;
  } catch (e) {}
  const fallback = localAppDataDir();
  if (ensureWritableDir(fallback)) return fallback;
  return sibling;
}
const DATA_DIR = resolveDataDir();
const CONFIG_DIR = path.join(APP_DIR, 'config');

try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {}
app.setPath('userData', DATA_DIR);

// v1.21：首次运行播种。打包时把订阅/设置放进 resources/seed/，目标文件不存在才复制。
// 这样便携版拷到新电脑，第一次打开就带着站点和播放器设置，而不是空壳引导页。
function seedUserData() {
  const seedDir = path.join(process.resourcesPath || APP_DIR, 'seed');
  const targets = [
    ['subscription.json', path.join(DATA_DIR, 'subscription.json')],
    ['settings.json', path.join(DATA_DIR, 'settings.json')],
  ];
  for (const [name, dest] of targets) {
    try {
      if (fs.existsSync(dest)) continue;
      const src = path.join(seedDir, name);
      if (!fs.existsSync(src)) continue;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
    } catch (e) {}
  }
}
seedUserData();

// 用户配置存储：订阅/设置都存在 DATA_DIR，应用本身不内置任何影视资源（空壳首启）
const userStore = new UserStore(DATA_DIR);

// ---- 内置自检：electron.exe --selftest -------------------------------------
// 在主进程内直接复现「首页取数」与「直播目录构建」两条链路，输出真实耗时与可用性。
// 结果写入 <DATA_DIR>/selftest.json，便于自动化回归。
async function runSelfTest() {
  const out = { startedAt: new Date().toISOString(), proxy: {}, home: [], live: {} };
  const write = () => {
    try { fs.writeFileSync(path.join(DATA_DIR, 'selftest.json'), JSON.stringify(out, null, 2), 'utf8'); } catch (e) {}
  };
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, 'YSCSites.json'), 'utf8'));
    const sites = (cfg.sites || []).filter((s) => /^https?:\/\//i.test(String(s.api || '')));

    // 1) 首页：复现 loadHomeData 的两步（先列表、分类并发补齐）
    // 并发跑，最多 6 个站点，避免个别坏站拖住整体
    const homeProbe = async (s) => {
      const base = String(s.api).replace(/[?&]$/, '');
      const q = (p) => base + (base.indexOf('?') >= 0 ? '&' : '?') + p;
      const t0 = Date.now();
      let listOk = false, nList = 0;
      try {
        const r = await httpGet(q('ac=videolist&pg=1'), { 'User-Agent': 'okhttp/3.15' }, 12000);
        if (r && r.status) { listOk = true; try { nList = (JSON.parse(r.body).list || []).length; } catch (e) {} }
      } catch (e) {}
      const tList = Date.now() - t0;
      const t1 = Date.now();
      let clsOk = false, nCls = 0;
      try {
        const r = await httpGet(q('ac=list'), { 'User-Agent': 'okhttp/3.15' }, 7000);
        if (r && r.status) { clsOk = true; try { nCls = (JSON.parse(r.body).class || []).length; } catch (e) {} }
      } catch (e) {}
      return {
        site: s.name, tListMs: tList, tClsMs: Date.now() - t1,
        listOk, clsOk, nList, nCls, totalMs: Date.now() - t0,
      };
    };
    const probeTargets = sites.slice(0, 8);
    const settled = await Promise.all(probeTargets.map((s) => homeProbe(s).catch(() => null)));
    settled.filter(Boolean).forEach((h) => out.home.push(h));
    write();

    // 2) 直播目录：解析本地源文件，统计频道与线路
    try {
      const parseTV = (text) => {
        const groups = []; let cur = null;
        text.split(/\r?\n/).forEach((line) => {
          line = line.trim(); if (!line) return;
          if (/#genre#\s*$/.test(line)) { cur = { name: line.replace(/,#genre#\s*$/, '').trim(), items: [] }; groups.push(cur); return; }
          const i = line.indexOf(',');
          if (i > 0 && cur) {
            const name = line.slice(0, i).trim();
            const urls = line.slice(i + 1).split(',').map((u) => u.trim()).filter((u) => /^https?:\/\//i.test(u));
            if (name && urls.length) cur.items.push({ name, urls });
          }
        });
        return groups.filter((g) => g.items.length);
      };
      const byName = new Map(); const cats = [];
      ['TVLives.txt', 'BiliLive.txt'].forEach((fn) => {
        let text = '';
        try { text = fs.readFileSync(path.join(CONFIG_DIR, fn), 'utf8'); } catch (e) {}
        parseTV(text).forEach((g) => {
          const cat = { source: fn, name: g.name, n: 0 };
          g.items.forEach((it) => {
            const key = it.name.toUpperCase().replace(/[\s\-_—]/g, '').replace(/(高清|超清|蓝光|HD|4K|1080P|720P)$/i, '').trim();
            if (!key) return;
            let ch = byName.get(key);
            if (!ch) { ch = { name: it.name, urls: [] }; byName.set(key, ch); }
            it.urls.forEach((u) => { if (ch.urls.indexOf(u) < 0) ch.urls.push(u); });
            cat.n++;
          });
          if (cat.n) cats.push(cat);
        });
      });
      out.live = {
        channels: byName.size,
        urls: Array.from(byName.values()).reduce((a, c) => a + c.urls.length, 0),
        multiLine: Array.from(byName.values()).filter((c) => c.urls.length > 1).length,
        cats: cats,
      };
    } catch (e) { out.live = { error: String(e && e.message || e) }; }

    // 3) 代理可用性：挑几个源实测走代理
    try {
      const samples = [];
      const files = ['TVLives.txt'];
      files.forEach((fn) => {
        let text = '';
        try { text = fs.readFileSync(path.join(CONFIG_DIR, fn), 'utf8'); } catch (e) {}
        text.split(/\r?\n/).forEach((line) => {
          const i = line.indexOf(',');
          if (i > 0) line.slice(i + 1).split(',').forEach((u) => { u = u.trim(); if (/^https?:/i.test(u)) samples.push(u); });
        });
      });
      const pick = [];
      const seen = new Set();
      samples.forEach((u) => {
        const m = u.match(/^https?:\/\/([^/:]+)/);
        const d = m ? m[1] : '?';
        if (!seen.has(d)) { seen.add(d); pick.push(u); }
      });
      const test = pick.slice(0, 6);
      out.proxy.samples = [];
      for (const u of test) {
        const r = await new Promise((resolve) => {
          const req = http.get('http://127.0.0.1:' + PROXY_PORT + '/s?u=' + encodeTarget(u), (resp) => {
            let body = '';
            resp.on('data', (c) => { if (body.length < 3000) body += c; });
            resp.on('end', () => resolve({ status: resp.statusCode, isM3U8: /#EXTM3U/.test(body) }));
          });
          req.on('error', (e) => resolve({ status: 0, error: String(e.message) }));
          req.setTimeout(15000, () => { req.destroy(); resolve({ status: 0, error: 'timeout' }); });
        });
        out.proxy.samples.push({ url: u.slice(0, 70), ...r });
        write();
      }
      out.proxy.ok = out.proxy.samples.filter((s) => s.status === 200 && s.isM3U8).length;
      out.proxy.total = out.proxy.samples.length;
    } catch (e) { out.proxy = { error: String(e && e.message || e) }; }

    out.finishedAt = new Date().toISOString();
    write();
    app.exit(0);
  } catch (e) {
    out.error = String(e && e.message || e);
    write();
    app.exit(1);
  }
}

let win = null;

function createWindow() {
  try{require('fs').appendFileSync('g:/Model/WorkBuddy/AI编程助手/MyTV_work/MediaShellApp/selftest.log','MARK_CREATEWIN '+new Date().toISOString()+'\n');}catch(e){}

  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    title: '影视舱 MediaShell',
    icon: path.join(APP_DIR, 'icon.png'),
    backgroundColor: '#0d0f14',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false,
      allowRunningInsecureContent: true,
      preload: path.join(APP_DIR, 'preload.js'),
    },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(APP_DIR, 'index.html'));
  win.once('ready-to-show', () => {
    try{require('fs').appendFileSync('g:/Model/WorkBuddy/AI编程助手/MyTV_work/MediaShellApp/selftest.log','MARK_READYTOSHOW '+new Date().toISOString()+'\n');}catch(e){}

    win.show();
    win.focus();
  });
  win.on('closed', () => { win = null; });
  // v1.12：主窗口移动/缩放时同步内嵌播放器承载窗口，保证视频始终贴在播放区
  try {
    win.on('move', () => { try { syncEmbedCarrier(); } catch (e) {} });
    win.on('resize', () => { try { syncEmbedCarrier(); } catch (e) {} });
    win.on('maximize', () => { try { syncEmbedCarrier(); } catch (e) {} });
    win.on('unmaximize', () => { try { syncEmbedCarrier(); } catch (e) {} });
    win.on('minimize', () => { try { if (embedCarrier && !embedCarrier.isDestroyed()) embedCarrier.hide(); } catch (e) {} });
    win.on('restore', () => { try { if (embedCarrier && !embedCarrier.isDestroyed()) embedCarrier.showInactive(); } catch (e) {} });
    // v1.22：Electron 全屏按 Esc 会自己退出，这里同步复位承载窗口与渲染层状态
    win.on('leave-full-screen', () => {
      if (!embedFullscreen) return;
      setEmbedFullscreen(false);
      try { win.webContents.send('live-embed-fullscreen-changed', false); } catch (e) {}
    });
  } catch (e) {}


  // 自动化自检模式：MSHELL_SELFTEST=1 时，渲染进程把关键耗时写入 userdata/selftest.json
  if (process.env.MSHELL_SELFTEST === '1') {
    const logPath = path.join(DATA_DIR, 'selftest-ui.json');
    const stLog = (m) => {
      try { fs.appendFileSync(path.join(DATA_DIR, 'selftest.log'), '[ST] ' + m + '\n'); } catch (e) {}
    };
    const writeSelfTest = (data) => {
      try { fs.writeFileSync(logPath, JSON.stringify(data, null, 2), 'utf8'); } catch (e) {}
    };
    stLog('selftest mode on, DATA_DIR=' + DATA_DIR);
    // 捕获渲染进程 console 输出，便于诊断启动期行为
    win.webContents.on('console-message', (...args) => {
      const msg = args.filter((a) => typeof a === 'string').join(' | ');
      if (/\[boot\]|\[live\]/.test(msg)) stLog('renderer: ' + msg);
    });
    win.webContents.on('did-finish-load', () => {
      stLog('did-finish-load');
      // 等首页首屏渲染
      setTimeout(async () => {
        stLog('start probing');
        const out = { startedAt: new Date().toISOString(), home: {}, live: {} };
        try {
          out.home = await win.webContents.executeJavaScript(`(async () => {
            const T = window.__msSelfTest;
            if (!T) return { error: 'no hook' };
            const site = (T.state.site && T.isCMS(T.state.site)) ? T.state.site : T.state.sites.find(s => T.isCMS(s));
            // 等 init 的启动测速完成（最多 15s），此时 state.site 已是健康站
            await new Promise(res => {
              const iv = setInterval(() => {
                if (T.state.bootReady) { clearInterval(iv); res(); }
              }, 200);
              setTimeout(() => { clearInterval(iv); res(); }, 15000);
            });
            const autoSite = T.state.site ? T.state.site.name : '-';
            const t0 = performance.now();
            T.renderSites(); T.renderHome();
            await new Promise(res => {
              const iv = setInterval(() => {
                if (document.querySelectorAll('#tvRows .poster').length > 0) { clearInterval(iv); res(); }
              }, 80);
              setTimeout(() => { clearInterval(iv); res(); }, 25000);
            });
            const tPosters = performance.now() - t0;
            // 等分类栏填充完成（分类走独立请求，可能晚于列表）
            await new Promise(res => {
              const iv = setInterval(() => {
                const n = document.querySelectorAll('#catBar .cat-pill:not(.skel-pill)').length;
                if (n > 1) { clearInterval(iv); res(); }
              }, 100);
              setTimeout(() => { clearInterval(iv); res(); }, 20000);
            });
            const tCats = performance.now() - t0;
            const catCount = document.querySelectorAll('#catBar .cat-pill:not(.skel-pill)').length;
            const posterCount = document.querySelectorAll('#tvRows .poster').length;
            const catBarText = document.querySelector('#catBar') ? document.querySelector('#catBar').innerText.slice(0, 200) : '';
            const banner = document.querySelector('#banner .btitle');
            // 实测图片加载：等所有海报图完成（含超时降级）
            const imgT0 = performance.now();
            await new Promise(res => {
              const iv = setInterval(() => {
                const bad = document.querySelectorAll('#tvRows .thumb.img-bad').length;
                const loading = document.querySelectorAll('#tvRows .thumb.imgloading').length;
                if (!loading) { clearInterval(iv); res(); }
              }, 150);
              setTimeout(() => { clearInterval(iv); res(); }, 12000);
            });
            const imgMs = Math.round(performance.now() - imgT0);
            const imgTotal = document.querySelectorAll('#tvRows .thumb').length;
            const imgBad = document.querySelectorAll('#tvRows .thumb.img-bad').length;
            return { site: autoSite, tPosters: Math.round(tPosters), tCats: Math.round(tCats), posterCount, catCount,
                     catBarText, bannerTitle: banner ? banner.textContent.slice(0,40) : '',
                     imgMs, imgTotal, imgBad };
          })()`, true);
          stLog('home done: ' + JSON.stringify(out.home).slice(0, 200));
          // 详情页实测
          try {
            out.detail = await win.webContents.executeJavaScript(`(async () => {
              const T = window.__msSelfTest;
              const site = (T.state.site && T.isCMS(T.state.site)) ? T.state.site : T.state.sites.find(s => T.isCMS(s));
              const raw = await window.MediaShell.httpGet(T.join(T.apiBase(site), {ac:'videolist', pg:1}), {'User-Agent':'okhttp/3.15'}, 12000);
              const list = (JSON.parse(raw.body).list) || [];
              if (!list.length) return { error: 'no items' };
              const v = list[0];
              const t0 = performance.now();
              await T.openDetail(site, v.vod_id, v.vod_name);
              await new Promise(res => {
                const iv = setInterval(() => {
                  if (document.querySelectorAll('#epGrid .ep').length) { clearInterval(iv); res(); }
                  else if (document.querySelector('#content .empty')) { clearInterval(iv); res(); }
                }, 100);
                setTimeout(() => { clearInterval(iv); res(); }, 20000);
              });
              return { title: String(v.vod_name || '').slice(0,20), tMs: Math.round(performance.now() - t0),
                       eps: document.querySelectorAll('#epGrid .ep').length,
                       srcTabs: document.querySelectorAll('#srcTabs .src-tab').length };
            })()`, true);
            stLog('detail done: ' + JSON.stringify(out.detail).slice(0, 200));
          } catch (e) { out.detail = { error: String(e && e.message || e) }; stLog('detail err: ' + (out.detail && out.detail.error)); }
        } catch (e) { out.home = { error: String(e && e.message || e) }; stLog('home err: ' + out.home.error); }
        try {
          out.live = await win.webContents.executeJavaScript(`(async () => {
            const T = window.__msSelfTest;
            if (!T) return { error: 'no hook' };
            const t0 = performance.now();
            T.setView('live');
            await new Promise(res => {
              const iv = setInterval(() => {
                if (T.liveState.channels && T.liveState.channels.length) { clearInterval(iv); res(); }
              }, 100);
              setTimeout(() => { clearInterval(iv); res(); }, 40000);
            });
            const t = performance.now() - t0;
            const firstPass = T.liveState.channels.length;
            // 等远程源后台补充完成（赛事/轮播 m3u 实测 1~3.5s）
            await new Promise(res => setTimeout(res, 6000));
            const afterRemote = T.liveState.channels.length;
            const cats = T.liveState.cats.map(c => ({ name: c.name, n: c.channelIds.length }));
            const cache = T.getLiveCache() || {};
            const srcDetail = {};
            Object.keys(cache).forEach(k => { srcDetail[k] = (cache[k]||[]).reduce((a,g)=>a+(g.items||[]).length,0); });
            const cfgTest = {};
            for (const f of ['TVLives.txt','BiliLive.txt']) {
              try { const tt = await window.MediaShell.readConfig(f); cfgTest[f] = 'OK:' + tt.length; }
              catch (e) { cfgTest[f] = 'ERR:' + (e && e.message || e); }
            }
            // 实测 DOM 渲染耗时（重复 5 次取平均）
            let renderMs = 0, nodeCount = 0;
            for (let i = 0; i < 5; i++) {
              const r0 = performance.now();
              T.renderLiveTree();
              renderMs += (performance.now() - r0);
            }
            nodeCount = document.querySelectorAll('#liveTree .live-ch').length;
            const catHeadCount = document.querySelectorAll('#liveTree .live-cat-head').length;
            const moreCount = document.querySelectorAll('#liveTree .live-more').length;
            return { channels: T.liveState.channels.length, firstPass, afterRemote, cats: cats.length, tMs: Math.round(t),
                     sources: Object.keys(cache), srcDetail, cfgTest,
                     renderAvgMs: Math.round(renderMs / 5),
                     domNodes: nodeCount, catHeads: catHeadCount, moreBtns: moreCount,
                     catList: cats.slice(0, 14) };
          })()`, true);
          stLog('live done: ' + JSON.stringify(out.live).slice(0, 400));
        } catch (e) { out.live = { error: String(e && e.message || e) }; stLog('live err: ' + out.live.error); }
        out.finishedAt = new Date().toISOString();
        writeSelfTest(out);
        stLog('written selftest.json');
        app.quit();
      }, 3000);
    });
  }
}

try{require('fs').appendFileSync('g:/Model/WorkBuddy/AI编程助手/MyTV_work/MediaShellApp/selftest.log','MARK_WHENREADY '+new Date().toISOString()+'\n');}catch(e){}
app.whenReady().then(() => {
  // Disable the default User-Agent reveal where not needed
  startProxy();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

// ---- Safe local file reader (config only) --------------------------------
// 说明：影视资源不再内置于 config/（空壳首启）。这里保留的只读名单用于读取
// 用户导入后落盘的辅助文件（如直播源 TXT），主订阅走 user-store。
const SAFE_FILES = new Set([
  'YSCSites.json', 'TVBoxDesktop.json', 'aizheteng.json', 'zheteng.json',
  'TVLives.txt', 'BiliLive.txt', 'LiveSports.txt',
]);
ipcMain.handle('read-config', async (_e, name) => {
  if (!SAFE_FILES.has(name)) throw new Error('blocked file: ' + name);
  const p = path.join(CONFIG_DIR, name);
  return fs.readFileSync(p, 'utf8');
});
ipcMain.handle('list-configs', async () => Array.from(SAFE_FILES));

// ---- 用户配置存储（订阅 / 设置 / 备份 / 重置）------------------------------
// 空壳首启：get-subscription 返回 null 表示用户还没导入任何影视接口。
ipcMain.handle('get-subscription', async () => userStore.getSubscription());
ipcMain.handle('get-settings', async () => userStore.getSettings());
ipcMain.handle('save-settings', async (_e, patch) => userStore.saveSettings(patch || {}));
ipcMain.handle('save-subscription', async (_e, cfg) => userStore.saveSubscription(cfg));
ipcMain.handle('has-subscription', async () => userStore.hasSubscription());
ipcMain.handle('store-info', async () => userStore.info());

// 导出备份：写到用户选择的路径
ipcMain.handle('export-backup', async (_e, payload) => {
  const data = payload && payload.subscription ? payload : userStore.exportBackup();
  const r = await dialog.showSaveDialog({
    title: '导出配置备份',
    defaultPath: path.join(app.getPath('documents') || DATA_DIR, 'MediaShell-backup-' + new Date().toISOString().slice(0, 10) + '.json'),
    filters: [{ name: 'JSON 配置文件', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePath) return { canceled: true };
  fs.writeFileSync(r.filePath, JSON.stringify(data, null, 2), 'utf8');
  return { ok: true, file: r.filePath };
});

// 导入备份：从用户选择的文件读回
ipcMain.handle('import-backup', async () => {
  const r = await dialog.showOpenDialog({
    title: '导入配置备份',
    properties: ['openFile'],
    filters: [{ name: 'JSON 配置文件', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePaths || !r.filePaths.length) return { canceled: true };
  try {
    const raw = fs.readFileSync(r.filePaths[0], 'utf8');
    const payload = JSON.parse(raw);
    const applied = userStore.importBackup(payload);
    return { ok: true, file: r.filePaths[0], applied };
  } catch (e) {
    return { error: String(e && e.message || e) };
  }
});

// 重置：清空所有用户配置，恢复到空壳状态
ipcMain.handle('reset-userdata', async () => {
  const removed = userStore.resetAll();
  return { ok: true, removed };
});

// ---- HTTP proxy: renderer cannot do cross-origin CMS requests -------------
// 安全防护：部分采集站域名过期后被拍卖/劫持，实测会 302 跳到博彩类域名
// （如 683469.online）。这里对重定向目标做黑名单校验，命中即拒绝，
// 绝不在应用内跟随跳转到可疑站点。
const BLOCKED_REDIRECT = [
  /683469\.online/i,
  /\.(?:online|top|vip|xyz|shop|club)\b/i,
  /(?:casino|bet|sportsbook|poker|slots|sexy|porn|xxx|av)\b/i,
  // v1.13.6：实测虎牙采集（www.huyaapi.com）偶发 302 跳到博彩落地页
  // https://iiwbo32.qjxns.com/index.html?channelCode=... （采集域名被转让/劫持）。
  // 该域名不含上面任何关键词，会漏过 → 显式加入。
  /qjxns\.com/i,
];

function isBlockedUrl(u) {
  try {
    const url = new URL(u);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;
    const host = url.hostname.toLowerCase();
    // 只拦可疑的顶级域组合，避免误伤正常站点
    return BLOCKED_REDIRECT.some((re) => re.test(host));
  } catch (e) { return true; }
}

// 修复要点：
//  1) req.setTimeout 在收到响应头后仍会继续计时，部分服务器（Cloudflare 等）保持
//     keep-alive 不关闭连接，超时会把「已成功返回」的请求误杀 → 表现为接口偶发失败。
//     改为：收到响应头即清除超时，仅在「尚未收到响应头」阶段才算超时。
//  2) 跟随重定向时保留同一个 deadline，避免链式请求无限延长。
//  3) 加上 gzip 解压与浏览器 UA，减小传输量并绕过部分站点的 UA 拦截。
//  4) 重定向目标做黑名单校验，防止跟随到博彩/风险站点。
const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// v1.13.6：证书放宽白名单。
// 实测（2026-11-24）：光速影视（api.guangsuapi.com）与虎牙采集/HLS（www.huyaapi.com）
// 服务端证书是**自签名且已过期**：subject/issuer 均为 C=cn,ST=sh,...,CN=sh,emailAddress=sh@sh.com，
// 有效期 2024-04-29 ~ 2025-04-29（已过期约 19 个月）。任何严格校验的客户端都会拒绝：
//   · Node https 模块 → "certificate has expired"（应用真实链路）
//   · Electron net 模块 → net::ERR_CERT_AUTHORITY_INVALID
//   而 curl/openssl 有时能拿到 Cloudflare 边缘节点的正规证书（Google Trust Services），
//   所以「浏览器能开、壳里是空的」—— 实测两站数据仍在（total=119106 / 118031）。
// 处理：仅对下面白名单域名跳过证书校验；其它域名一律严格校验，避免整体削弱安全性。
const INSECURE_CERT_HOSTS = [
  'api.guangsuapi.com',   // 光速影视 / 短剧点播 / 赛事点播
  'www.huyaapi.com',      // 虎牙采集 / 虎牙HLS / 少儿动漫点播
];
function isInsecureCertHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return INSECURE_CERT_HOSTS.some((d) => h === d || h.endsWith('.' + d));
}

// v1.14：连接池（keep-alive）—— 采集站一次搜索/首页会连发多个请求，
// 每次重建 TCP+TLS 握手很慢（实测连续请求 65ms → 复用后 54ms，约 17%）。
// 分三个池，避免证书策略串味：
//   严格 HTTPS 池：绝大多数域名，正常校验证书；
//   宽松 HTTPS 池：仅自签名/过期证书白名单域名（光速/虎牙），跳过校验；
//   HTTP 池：明文站。
// ⚠️ 不能把白名单域名塞进严格池再靠 per-request 的 rejectUnauthorized 绕过——
// keep-alive 复用的 socket 不会重新握手，per-request TLS 选项不生效。
const AGENT_OPTS = { keepAlive: true, keepAliveMsecs: 1000, maxSockets: 12, maxFreeSockets: 6, timeout: 15000 };
const agentHttpsStrict = new https.Agent(AGENT_OPTS);
const agentHttpsLoose = new https.Agent(Object.assign({}, AGENT_OPTS, { rejectUnauthorized: false }));
const agentHttp = new http.Agent(AGENT_OPTS);
function agentFor(urlObj) {
  if (urlObj.protocol !== 'https:') return agentHttp;
  return isInsecureCertHost(urlObj.hostname) ? agentHttpsLoose : agentHttpsStrict;
}

function httpGet(rawUrl, headers, timeout, deadline, depth) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(rawUrl); } catch (e) { return reject(e); }
    const mod = url.protocol === 'https:' ? https : http;
    deadline = deadline || Date.now() + (timeout || 15000);
    depth = depth || 0;
    const left = deadline - Date.now();
    if (left <= 0) return reject(new Error('timeout'));
    const opts = {
      method: 'GET',
      hostname: url.hostname,
      port: url.port || undefined,
      path: url.pathname + url.search,
      // v1.14：用连接池复用 TCP/TLS；不能再发 Connection: close，否则每次都新建连接。
      // headers 里若显式传了 Connection 仍以调用方为准（保留可覆盖性）。
      agent: agentFor(url),
      headers: Object.assign({
        'User-Agent': DEFAULT_UA,
        'Accept': '*/*',
        'Accept-Encoding': 'gzip, deflate',
      }, headers || {}),
    };
    // v1.13.6：UA 归一化。
    // 采集站对 UA 敏感：实测虎牙（www.huyaapi.com）在 okhttp/3.15 下**直接超时**，
    // 必须用浏览器 UA 才返回 JSON（total=118031）；光速影视两者皆可。
    // 历史代码全项目都用 'okhttp/3.15' 覆盖默认 Chrome UA（影视仓沿用习惯），
    // 这里把 okhttp/3.15 视为「未指定」，统一回落到 DEFAULT_UA（Chrome），
    // 一处改动全局生效，不必逐个调用点改。
    if (String(opts.headers['User-Agent'] || '').toLowerCase() === 'okhttp/3.15') {
      opts.headers['User-Agent'] = DEFAULT_UA;
    }
    // v1.13.6：白名单域名跳过证书校验（自签名 + 已过期，见上方注释）。
    // v1.14：改为在 agentHttpsLoose 上统一设置，这里不再传 per-request TLS 选项——
    // 实测 per-request 的 checkServerIdentity 函数会破坏 keep-alive 的 socket key 匹配，
    // 导致连接池失效（4 次请求卡住不复用）。白名单判断已包含在 agentFor() 中。
    let gotHeaders = false;
    // v1.20：硬墙钟超时。req.setTimeout 只是「socket 空闲」计时器，收到数据就重置，
    // 实测采集站会「先给响应头、body 卡住不结束」——此时 socket 一直有活动，
    // setTimeout 永远不触发，一个分类请求能挂 100~240 秒，把整页聚合拖死。
    // 这里额外挂一个墙钟定时器，到点一律 destroy，总耗时严格受 deadline 约束。
    let hardTimer = null;
    const armHard = (ms) => {
      if (hardTimer) clearTimeout(hardTimer);
      hardTimer = setTimeout(() => {
        try { req.destroy(new Error('timeout')); } catch (e) {}
      }, Math.max(1, ms));
    };
    const clearHard = () => { if (hardTimer) { clearTimeout(hardTimer); hardTimer = null; } };
    armHard(left);
    const req = mod.request(opts, (res) => {
      gotHeaders = true;
      req.setTimeout(0);           // 已收到响应头，取消 socket 空闲超时
      // follow redirects (max 5)
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && depth < 5) {
        res.resume();
        let next;
        try { next = new URL(res.headers.location, rawUrl).href; }
        catch (e) { clearHard(); return reject(e); }
        // 安全：拒绝跟随到可疑域名（采集站过期后被拍卖跳转到博彩站）
        if (isBlockedUrl(next)) {
          clearHard();
          return reject(new Error('目标被重定向到可疑站点，已阻止：' + (new URL(next)).hostname));
        }
        clearHard();
        return httpGet(next, headers, timeout, deadline, depth + 1).then(resolve, reject);
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        clearHard();
        let buf = Buffer.concat(chunks);
        const enc = String(res.headers['content-encoding'] || '');
        if (/gzip/i.test(enc)) { try { buf = zlib.gunzipSync(buf); } catch (e) {} }
        else if (/deflate/i.test(enc)) { try { buf = zlib.inflateSync(buf); } catch (e) {} }
        let body;
        const ct = String(res.headers['content-type'] || '');
        if (/gb2312|gbk/i.test(ct)) {
          try { body = new TextDecoder('gbk').decode(buf); } catch (e) { body = buf.toString('utf8'); }
        } else {
          body = buf.toString('utf8');
        }
        resolve({ status: res.statusCode, body, headers: res.headers, bytes: buf.length });
      });
      res.on('error', (e) => { clearHard(); reject(e); });
    });
    req.setTimeout(left, () => {
      if (!gotHeaders) { clearHard(); req.destroy(new Error('timeout')); }
    });
    req.on('error', (e) => { clearHard(); reject(e); });
    req.end();
  });
}
ipcMain.handle('http-get', async (_e, url, headers, timeout) => {
  // 部分采集站首包会挂起（实测虎牙/量子/短剧点播），重试一次即可成功。
  // timeout 语义 = 「总预算」（含重试），而不是单次超时：
  //   首次用全部剩余预算 → 失败后等 350ms → 二次用剩余预算的一半。
  // 这样渲染层传入 8s 就真的最多等 8s，不会因为重试翻倍成 15s。
  const budget = timeout || 15000;
  const deadline = Date.now() + budget;
  const t0 = Date.now();
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const remain = deadline - Date.now();
    if (remain <= 0) break;
    const tmo = attempt === 0 ? remain : Math.max(2500, Math.round(remain / 2));
    try {
      const r = await httpGet(url, headers, tmo);
      if (r && r.status) return r;
      lastErr = new Error(r && r.error || '空响应');
    } catch (err) { lastErr = err; }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 350));
  }
  return { status: 0, body: '', error: String(lastErr && lastErr.message || lastErr), elapsed: Date.now() - t0 };
});

// ---- Open links / external players ---------------------------------------
ipcMain.handle('open-external', async (_e, url) => {
  if (!/^https?:\/\//i.test(url)) return false;
  await shell.openExternal(url);
  return true;
});
// Write a short .m3u next to the app and open it with the system player.
ipcMain.handle('open-with-player', async (_e, streamUrl, title) => {
  const safe = String(title || 'stream').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
  const file = path.join(DATA_DIR, safe + '.m3u8');
  fs.writeFileSync(file, '#EXTM3U\n#EXTINF:-1,' + safe + '\n' + streamUrl + '\n', 'utf8');
  try { await shell.openPath(file); return file; }
  catch (e) { return { error: String(e) }; }
});

// ---- Playlist import: user can drop a subscription URL --------------------
ipcMain.handle('save-config', async (_e, name, content) => {
  if (!SAFE_FILES.has(name)) throw new Error('blocked file: ' + name);
  const p = path.join(CONFIG_DIR, name);
  fs.writeFileSync(p, content, 'utf8');
  return true;
});

// ---- lightweight external players (mpv / VLC / PotPlayer) ------------------
// 浏览器内 HLS 软解在电脑上很卡；调用轻量硬件解码播放器体验接近手机端。
const PLAYER_CANDIDATES = {
  mpv: [
    // v1.21：包内自带的 mpv（extraResources -> resources/players/mpv.exe）。
    // 便携版换机时不必再要求对方手动放 D:\MediaShellPlayers\mpv.exe。
    path.join(process.resourcesPath || '', 'players', 'mpv.exe'),
    // 也支持把 players 文件夹放在 exe 同级，跟 exe 一起拷走
    path.join(EXE_DIR, 'players', 'mpv.exe'),
    path.join(DATA_DIR, 'players', 'mpv.exe'),
    'C:\\Program Files\\mpv\\mpv.exe',
    'C:\\Program Files (x86)\\mpv\\mpv.exe',
    'D:\\MediaShellPlayers\\mpv.exe',
  ],
  vlc: [
    'C:\\Program Files\\VideoLAN\\VLC\\vlc.exe',
    'C:\\Program Files (x86)\\VideoLAN\\VLC\\vlc.exe',
  ],
  potplayer: [
    'C:\\Program Files\\DAUM\\PotPlayer\\PotPlayerMini64.exe',
    'C:\\Program Files\\DAUM\\PotPlayer\\PotPlayerMini.exe',
    'C:\\Program Files (x86)\\DAUM\\PotPlayer\\PotPlayerMini.exe',
  ],
};
ipcMain.handle('detect-players', async () => {
  const found = {};
  for (const [key, paths] of Object.entries(PLAYER_CANDIDATES)) {
    found[key] = paths.find((p) => { try { return fs.existsSync(p); } catch (e) { return false; } }) || null;
  }
  return found;
});
// 当前由本壳启动的外部播放器进程（单实例：换台/换线/退出时先关掉，避免多窗口 + 后台残留声音）
let externalChild = null;
// v1.26.1：退出中标记。退出瞬间 mpv 被 taskkill → 渲染层收到 end-file → 自动换源又拉起
// 一个新 mpv → 应用退出后新 mpv 成孤儿继续出声。退出开始后一律拒绝再拉播放器。
let appQuitting = false;
function killExternalPlayer(sync) {
  if (!externalChild) return;
  const c = externalChild;
  externalChild = null;
  try {
    if (process.platform === 'win32' && c.pid) {
      // detached 进程需用 /T 连带子进程一起结束，否则 mpv 可能残留后台音频
      // v1.26.1：退出路径用 spawnSync 同步等杀掉，避免主进程先退、taskkill 未及执行的竞态
      if (sync) spawnSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
      else spawn('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      c.kill('SIGTERM');
    }
  } catch (e) {}
}

// ---- v1.12 直播内嵌播放 ---------------------------------------------------
// 需求：mpv 画面留在壳内的播放区，不要弹出独立窗口。
// 原理：mpv 支持 --wid=<HWND>，会把视频窗口挂成父窗口的子窗口；
//   但 Chromium 渲染层(Chrome_RenderWidgetHostHWND)会盖住原生子窗口，
//   所以承载窗口必须 transparent:true —— 此时不创建渲染层，mpv 直接可见。
// 承载窗口尺寸/位置 = 渲染进程上报的播放区屏幕坐标，随主窗口移动而同步。
let embedCarrier = null;
let embedChild = null;
let embedPipeName = null;
let embedSock = null;
let embedMpvLogPath = null;

// 生成 mpv 的 input.conf（必须放在纯 ASCII 路径，否则 mpv 打不开）
// 注意：--input-conf 只是替换「用户配置文件」，mpv 内置键位仍生效
//   （默认 ESC / q / Q 都是 quit，不是 cycle fullscreen！v1.25 踩坑）
function embedInputConf() {
  try {
    const dir = path.join(process.env.TEMP || process.env.TMP || 'C:\\Windows\\Temp', 'MediaShell');
    fs.mkdirSync(dir, { recursive: true });
    const p = path.join(dir, 'input.conf');
    const body = [
      '# MediaShell 内嵌播放键位（v1.25）',
      '# ESC 交由 Electron 退出全屏，禁止 mpv 内置 quit 杀掉播放器',
      'ESC ignore',
      'q ignore',
      'Q ignore',
      'MBTN_LEFT ignore',
      'MBTN_LEFT_DBL cycle fullscreen',
      '',
    ].join('\n');
    fs.writeFileSync(p, body, 'utf8');
    return p;
  } catch (e) { return ''; }
}

// 连接 mpv 的 IPC 命名管道（用于转发暂停/全屏等控制命令）
function connectEmbedIpc(pipeName) {
  return new Promise((resolve) => {
    let net = null;
    try { net = require('net'); } catch (e) { resolve(null); return; }
    let sock = null;
    try {
      sock = net.connect(pipeName);
    } catch (e) { resolve(null); return; }
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    sock.on('connect', () => finish(sock));
    sock.on('error', () => finish(null));
    setTimeout(() => finish(null), 2500);
  });
}

// ---- mpv IPC 请求/响应（get_property 用来同步 fullscreen/pause 状态到壳内状态条）----
let embedReqSeq = 0;
const embedPending = new Map();   // request_id -> resolve

function parseEmbedIpc(buf) {
  const text = buf.toString('utf8');
  let idx = 0;
  while (true) {
    const nl = text.indexOf('\n', idx);
    if (nl < 0) break;
    const line = text.slice(idx, nl).trim();
    idx = nl + 1;
    if (!line) continue;
    let obj = null;
    try { obj = JSON.parse(line); } catch (e) { continue; }
    if (obj && obj.request_id != null && embedPending.has(obj.request_id)) {
      const r = embedPending.get(obj.request_id);
      embedPending.delete(obj.request_id);
      try { r(obj); } catch (e) {}
    }
    // v1.24：mpv 播放结束/断流事件 → 渲染层据此自动换源。
    // quit/stop/redirect 是主动停播或 mpv 内部重定向，不算线路故障。
    if (obj && obj.event === 'end-file' && win && !win.isDestroyed()) {
      const reason = String(obj.reason || '');
      if (reason !== 'quit' && reason !== 'stop' && reason !== 'redirect') {
        try { win.webContents.send('live-embed-event', { event: 'end-file', reason }); } catch (e) {}
      }
    }
  }
}

// 取到可用的 IPC socket（必要时新建）
async function ensureEmbedSock() {
  if (embedSock && !embedSock.destroyed) return embedSock;
  if (!embedPipeName) return null;
  const s = await connectEmbedIpc(embedPipeName);
  if (!s) return null;
  embedSock = s;
  s.on('data', parseEmbedIpc);
  s.on('error', () => { if (embedSock === s) embedSock = null; });
  s.on('close', () => { if (embedSock === s) embedSock = null; });
  return s;
}

// 向内嵌 mpv 发送一条 IPC 命令
ipcMain.handle('live-embed-cmd', async (_e, cmd) => {
  const s = await ensureEmbedSock();
  if (!s) return { error: embedPipeName ? 'ipc-connect-failed' : 'no-pipe' };
  try {
    s.write(JSON.stringify({ command: cmd }) + '\n');
    return { ok: true };
  } catch (e) { return { error: String(e && e.message || e) }; }
});

// 查询内嵌 mpv 的属性（fullscreen / pause / time-pos …），用于把状态同步到壳内状态条
ipcMain.handle('live-embed-query', async (_e, prop) => {
  const s = await ensureEmbedSock();
  if (!s) return { error: embedPipeName ? 'ipc-connect-failed' : 'no-pipe' };
  const id = ++embedReqSeq;
  return new Promise((resolve) => {
    const timer = setTimeout(() => { embedPending.delete(id); resolve({ error: 'timeout' }); }, 1500);
    embedPending.set(id, (obj) => {
      clearTimeout(timer);
      if (obj && obj.error === 'success') resolve({ value: obj.data });
      else resolve({ error: String((obj && obj.error) || 'bad-response') });
    });
    try { s.write(JSON.stringify({ command: ['get_property', String(prop)], request_id: id }) + '\n'); }
    catch (e) { clearTimeout(timer); embedPending.delete(id); resolve({ error: String(e && e.message || e) }); }
  });
});

// 关闭承载窗口与内嵌播放器
function closeEmbed(sync) {
  if (embedSock) { try { embedSock.destroy(); } catch (e) {} embedSock = null; }
  embedPipeName = null;
  embedMpvLogPath = null;
  if (embedChild) {
    const c = embedChild;
    embedChild = null;
    try {
      if (process.platform === 'win32' && c.pid) {
        // v1.26.1：退出路径用 spawnSync 同步等杀掉，防止退出竞态漏杀
        if (sync) spawnSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
        else spawn('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
      } else { c.kill('SIGTERM'); }
    } catch (e) {}
  }
  if (embedCarrier) {
    const w = embedCarrier;
    embedCarrier = null;
    embedPip = false;
    embedFullscreen = false;
    embedFsBounds = null;
    try { w.destroy(); } catch (e) {}
  }
  showOverlay(false);   // v1.13.5：停播 → 收起右下角浮层
}

// v1.13.1：画中画（小窗）状态。Windows 上 Electron 不能改已有窗口的 parent，
// 因此对承载窗口做「置顶 + 缩到屏幕右下角」实现悬浮小窗；mpv 子窗口跟着缩放，画面连续。
let embedPip = false;
let embedPipBounds = null;
const PIP_W = 480, PIP_H = 270, PIP_MARGIN = 24;
// v1.22：内嵌播放的「真全屏」状态。
// 根因：mpv 以 --wid 挂成承载窗口的**子窗口**，承载窗口尺寸恰好等于播放区，
// 给 mpv 发 `set fullscreen=yes` 时子窗口被父窗口裁回播放区，画面根本不会全屏。
// 正解是让承载窗口（父窗口）铺满屏幕、mpv 子窗口随 WM_SIZE 自动跟随。
let embedFullscreen = false;
let embedFsBounds = null;
// v1.25.1：leave-full-screen ↔ setEmbedFullscreen 重入守卫。
// 旧实现先调用 win.setFullScreen(false) 再翻转 embedFullscreen，ESC 触发的
// leave-full-screen 会再次调用 setEmbedFullscreen(false) → 无限递归 → 主进程栈溢出崩溃。
let embedFsSyncing = false;

function setEmbedFullscreen(on) {
  on = !!on;
  if (embedFsSyncing || on === embedFullscreen) return { ok: true, fullscreen: embedFullscreen };
  if (!embedCarrier || embedCarrier.isDestroyed()) return { error: 'no-carrier' };
  embedFsSyncing = true;
  try {
    if (on && !embedFullscreen) {
      if (embedPip) setEmbedPip(false);   // 小窗态先还原，避免两套 bounds 抢
      embedFsBounds = embedCarrier.getBounds();
      const disp = require('electron').screen.getDisplayMatching(embedFsBounds);
      // 主窗口一起进全屏：Esc 由 Electron 自动退出，且主窗口 DOM 仍是退出通道之一
      try { win.setFullScreen(true); } catch (e) {}
      embedCarrier.setBounds(disp.bounds);
      embedCarrier.setAlwaysOnTop(true, 'screen-float');
      try { embedCarrier.showInactive(); } catch (e) {}
      embedFullscreen = true;
      showOverlay(false);                 // 按钮已移出画面，全屏时不显示浮层
      // v1.25：把键盘焦点交还主窗口，ESC 由 Electron 退出全屏（mpv 子窗口已禁键盘）
      try { win.focus(); win.webContents.focus(); } catch (e) {}
    } else if (!on && embedFullscreen) {
      embedFullscreen = false;            // 先翻状态，再改窗口全屏态，切断事件重入
      try { win.setFullScreen(false); } catch (e) {}
      embedCarrier.setAlwaysOnTop(false);
      if (embedFsBounds) embedCarrier.setBounds(embedFsBounds);
      embedFsBounds = null;
      syncEmbedCarrier();                 // 按最新播放区矩形复位
    }
    return { ok: true, fullscreen: embedFullscreen };
  } catch (e) { return { error: String(e && e.message || e) }; }
  finally { embedFsSyncing = false; }
}
ipcMain.handle('live-embed-fullscreen', async (_e, on) => setEmbedFullscreen(!!on));

function setEmbedPip(on) {
  if (!embedCarrier || embedCarrier.isDestroyed()) return { error: 'no-carrier' };
  if (embedFullscreen) setEmbedFullscreen(false);  // v1.22：先退出全屏再进小窗
  try {
    if (on && !embedPip) {
      // 记住当前播放区位置，退出小窗时还原
      embedPipBounds = embedCarrier.getBounds();
      const wa = require('electron').screen.getPrimaryDisplay().workArea;
      const x = Math.round(wa.x + wa.width - PIP_W - PIP_MARGIN);
      const y = Math.round(wa.y + wa.height - PIP_H - PIP_MARGIN);
      embedCarrier.setBounds({ x, y, width: PIP_W, height: PIP_H });
      // owned window 提升为置顶，脱离主窗口折叠顺序；loadURL 依然禁止（渲染层会盖住 mpv）
      embedCarrier.setAlwaysOnTop(true, 'screen-float');
      embedCarrier.showInactive();
      embedPip = true;
      showOverlay(false);        // v1.13.5：画面已飞到屏幕右下角，浮层收起避免遮挡/错位
    } else if (!on && embedPip) {
      embedCarrier.setAlwaysOnTop(false);
      if (embedPipBounds) embedCarrier.setBounds(embedPipBounds);
      embedPip = false;
      embedPipBounds = null;
      showOverlay(false);        // v1.22：按钮移出画面，区外工具栏常显
    }
    return { ok: true, pip: embedPip };
  } catch (e) { return { error: String(e && e.message || e) }; }
}
ipcMain.handle('live-embed-pip', async (_e, on) => setEmbedPip(!!on));

// 依据播放区屏幕坐标重建承载窗口（首次创建或几何变化时）
// 注意：rect.relX/relY 是相对**主窗口客户区**左上角的偏移（getBoundingClientRect 坐标系），
// 而窗口坐标原点是窗口边框左上角 —— 必须用 contentBounds 的原点，否则会差一个标题栏高度。
function ensureEmbedCarrier(rect) {
  const cb = win.getContentBounds();
  const x = Math.round(cb.x + rect.relX), y = Math.round(cb.y + rect.relY);
  const width = Math.max(64, Math.round(rect.width));
  const height = Math.max(64, Math.round(rect.height));
  if (embedCarrier && !embedCarrier.isDestroyed()) {
    try {
      const b = embedCarrier.getBounds();
      if (b.x === x && b.y === y && b.width === width && b.height === height) return embedCarrier;
      embedCarrier.setBounds({ x, y, width, height });
      return embedCarrier;
    } catch (e) {}
  }
  if (embedCarrier) { try { embedCarrier.destroy(); } catch (e) {} embedCarrier = null; }
  embedCarrier = new BrowserWindow({
    x, y, width, height,
    frame: false, transparent: true, backgroundColor: '#00000000',
    show: false, skipTaskbar: true, hasShadow: false,
    resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, focusable: false, roundedCorners: false,
    // parent = 主窗口 → owned window：始终浮在主窗口之上，主窗口最小化时一起隐藏，
    // 也不会盖住其它应用（比 alwaysOnTop 更贴近“贴在播放区里”的直觉）。
    parent: win,
    webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  // 关键：**绝不能 loadURL**。一旦加载任何页面，Chromium 会在承载窗口里创建
  // Chrome_RenderWidgetHostHWND 渲染层，它会盖住 mpv 的原生子窗口 → 播放区全黑。
  // 保持空白（不加载）就没有渲染层，mpv 视频窗口直接可见（已用 4 变体对照实测确认）。
  // 鼠标穿透：让承载窗口不拦截点击，主窗口渲染层才能收到单击/双击事件，
  // 再通过 mpv IPC 转发暂停/全屏等命令给内嵌播放器。
  try { embedCarrier.setIgnoreMouseEvents(true, { forward: true }); } catch (e) {}
  return embedCarrier;
}

// 在承载窗口内启动 mpv（--wid 嵌入，不再弹出独立窗口）
ipcMain.handle('live-embed', async (_e, playerKey, url, decodeMode, rect) => {
  // v1.26.1：退出中拒绝再拉播放器（防孤儿 mpv 后台出声）
  if (appQuitting) return { error: 'quitting' };
  let exe = (PLAYER_CANDIDATES[playerKey] || []).find((p) => { try { return fs.existsSync(p); } catch (e) { return false; } });
  if (!exe) return { error: '未找到播放器：' + playerKey };
  if (!rect || !rect.width || !rect.height) return { error: '播放区尺寸无效' };

  closeEmbed();
  // v1.13.5：把播放区矩形记下来。
  // 浮层定位依赖 lastEmbedRect，而它原本只在渲染层上报 live-embed-rect 时才赋值；
  // 首次播放的时序是「先 live-embed(带 rect) → 后 live-embed-rect」，
  // 若不在这里先存一份，showOverlay(true) 定位时 lastEmbedRect 仍是 null，
  // 浮层会停在默认位置（实测偏到主窗口左上角附近）。
  lastEmbedRect = rect;
  const carrier = ensureEmbedCarrier(rect);
  try { carrier.showInactive(); } catch (e) { try { carrier.show(); } catch (e2) {} }

  // 等承载窗口 HWND 就绪后取句柄
  let hwnd = null;
  for (let i = 0; i < 30; i++) {
    try {
      const buf = carrier.getNativeWindowHandle();
      if (buf && buf.length) {
        hwnd = buf.length >= 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0));
        break;
      }
    } catch (e) {}
    await new Promise((r) => setTimeout(r, 60));
  }
  if (!hwnd) { closeEmbed(); return { error: '无法获取承载窗口句柄' }; }

  let args;
  let mpvLogPath = null;
  if (playerKey === 'mpv') {
    // IPC 管道：主进程用它转发暂停/全屏等控制命令（渲染层的鼠标事件在主窗口上）
    embedPipeName = '\\\\.\\pipe\\mshell-mpv-' + Date.now().toString(36);
    // mpv 自己写日志：直播黑屏/硬解失败时可直接查原因
    // 注意：mpv 用 ANSI 文件 API，路径含中文会静默失败 → 日志必须放纯 ASCII 路径
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const logDir = path.join(process.env.TEMP || process.env.TMP || 'C:\\Windows\\Temp', 'MediaShell');
      mpvLogPath = path.join(logDir, 'mpv-embed-' + stamp + '.log');
      embedMpvLogPath = mpvLogPath;
      fs.mkdirSync(logDir, { recursive: true });
      // 只保留最近 5 份，避免日志堆积
      try {
        fs.readdirSync(logDir)
          .filter((f) => /^mpv-embed-.*\.log$/.test(f))
          .sort().reverse().slice(5)
          .forEach((f) => { try { fs.unlinkSync(path.join(logDir, f)); } catch (e) {} });
      } catch (e) {}
    } catch (e) { mpvLogPath = null; }
    const inputConf = embedInputConf();
    args = ['--wid=' + hwnd.toString(),
      '--hwdec=' + (decodeMode === 'software' ? 'no' : 'auto-safe'),
      '--vo=gpu', '--cache-secs=8', '--profile=fast',
      '--force-window=yes', '--no-osc', '--title-bar=no',
      // v1.25：不让 mpv 视频子窗口吃键盘消息，ESC 交给 Electron 退出全屏；
      // 单击暂停/双击全屏走渲染层，不依赖 mpv 键盘绑定。
      '--input-vo-keyboard=no',
      '--input-ipc-server=' + embedPipeName];
    if (inputConf) args.push('--input-conf=' + inputConf);
    if (mpvLogPath) args.push('--log-file=' + mpvLogPath);
    args.push(url);
  } else {
    // VLC / PotPlayer 不支持 --wid，仍走独立窗口
    closeEmbed();
    return { error: 'not_embeddable' };
  }

  try {
    // 记录每次启动的参数摘要，方便复盘是哪条线路/哪个参数出的问题
    const child = spawn(exe, args, { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.unref();
    embedChild = child;
    try {
      const idx = path.join(DATA_DIR, 'mpv-embed-index.log');
      fs.mkdirSync(path.dirname(idx), { recursive: true });
      fs.appendFileSync(idx, '[' + new Date().toISOString() + '] ' + playerKey +
        ' exe=' + exe + '\n  args=' + args.join(' ') + '\n', 'utf8');
    } catch (e) {}
    child.on('exit', () => {
      if (embedChild === child) embedChild = null;
      // v1.25：mpv 意外退出（如 ESC quit）时收掉全屏，避免全屏置顶空壳遮住主窗口
      if (embedFullscreen) {
        try { setEmbedFullscreen(false); } catch (e) {}
        try { win.webContents.send('live-embed-fullscreen-changed', false); } catch (e) {}
      }
    });
    // v1.22：按钮移出画面（区外工具栏常显），不再创建/显示贴在画面上的浮层。
    // 返回 overlay:false 让渲染层 liveSetToolsFallback(true) 显示区外那份工具栏。
    const overlayOk = showOverlay(false);
    return { ok: true, exe, embedded: true, overlay: overlayOk };
  } catch (err) { closeEmbed(); return { error: String(err && err.message || err) }; }
});

// 主窗口移动/缩放 → 同步承载窗口位置
function syncEmbedCarrier() {
  if (!embedCarrier || embedCarrier.isDestroyed()) return;
  if (embedPip) return;  // v1.13.1：小窗模式下不跟随主窗口，保持悬浮在右下角
  if (embedFullscreen) return;  // v1.22：全屏时承载窗口自己占满屏幕，不能被拉回播放区
  try {
    const rect = lastEmbedRect;
    if (!rect) return;
    const cb = win.getContentBounds();
    embedCarrier.setBounds({
      x: Math.round(cb.x + rect.relX), y: Math.round(cb.y + rect.relY),
      width: Math.round(rect.width), height: Math.round(rect.height),
    });
  } catch (e) {}
  syncOverlayBounds();   // v1.13.5：浮层贴着播放区右下角，主窗口移动时一起跟
}
let lastEmbedRect = null;

// v1.13.5：直播「全屏/小窗」按钮浮到画面右下角。
// 难点：承载窗口（embedCarrier）尺寸恰好等于播放区矩形，原生 mpv 子窗口画在上面，
// 因此播放区内的一切 DOM 都被原生窗口盖住 —— 区内放按钮看不见（v1.13.1 的坑）。
// 方案：另开一个「浮层窗口」overlayWin，只装两个按钮，贴在播放区右下角。
//   · parent: win → owned window，只浮在主窗口之上，不会盖住其它应用；
//   · alwaysOnTop('screen-float') → 层级高于同为 owned 的承载窗口，能压在画面上；
//   · transparent + 无边框 → 只有按钮那两块可见，其余透出下面的画面。
// 位置随播放区几何变化同步（live-embed-rect 上报时一并更新）。
let overlayWin = null;
const OVERLAY_W = 196, OVERLAY_H = 50, OVERLAY_MARGIN = 12;

function ensureOverlay() {
  if (overlayWin && !overlayWin.isDestroyed()) return overlayWin;
  try {
    overlayWin = new BrowserWindow({
      width: OVERLAY_W, height: OVERLAY_H,
      frame: false, transparent: true, backgroundColor: '#00000000',
      show: false, skipTaskbar: true, hasShadow: false,
      resizable: false, movable: false, minimizable: false, maximizable: false,
      fullscreenable: false, focusable: true, roundedCorners: false,
      parent: win,
      webPreferences: {
        contextIsolation: false, nodeIntegration: true,
        backgroundThrottling: false,
      },
    });
    overlayWin.setAlwaysOnTop(true, 'screen-float');
    overlayWin.loadFile(path.join(APP_DIR, 'overlay.html'));
    overlayWin.on('closed', () => { overlayWin = null; });
  } catch (e) { overlayWin = null; }
  return overlayWin;
}

// 把浮层贴到播放区右下角（屏幕坐标）。播放区矩形来自渲染层上报的 relX/relY/width/height。
function syncOverlayBounds() {
  if (!overlayWin || overlayWin.isDestroyed()) return;
  const rect = lastEmbedRect;
  if (!rect || !rect.width || !rect.height) return;
  try {
    // 保险：每次同步都重新提一次层级。承载窗口若被重建（几何剧变等边缘情况），
    // 浮层可能掉到它下面去，重新 setAlwaysOnTop 可把浮层拉回最上层。
    overlayWin.setAlwaysOnTop(true, 'screen-float');
    const cb = win.getContentBounds();
    const px = Math.round(cb.x + rect.relX);
    const py = Math.round(cb.y + rect.relY);
    const x = px + Math.round(rect.width) - OVERLAY_W - OVERLAY_MARGIN;
    const y = py + Math.round(rect.height) - OVERLAY_H - OVERLAY_MARGIN;
    overlayWin.setBounds({ x, y, width: OVERLAY_W, height: OVERLAY_H });
  } catch (e) {}
}

// 显示/隐藏浮层。小窗（pip）模式下画面已飞到屏幕右下角，浮层无意义 → 隐藏。
// 返回浮层是否可用（创建失败时渲染层回退到区外工具栏）。
function showOverlay(on) {
  try {
    if (!on) { if (overlayWin && !overlayWin.isDestroyed()) overlayWin.hide(); return false; }
    const w = ensureOverlay();
    if (!w) return false;
    syncOverlayBounds();
    w.showInactive();   // 不抢主窗口焦点
    return true;
  } catch (e) { return false; }
}

// 浮层按钮点击 → 转发给主窗口渲染层执行对应动作
ipcMain.on('live-overlay-action', (_e, action) => {
  try { if (win && !win.isDestroyed()) win.webContents.send('live-overlay-action', action); }
  catch (e) {}
});

// 渲染进程上报播放区相对主窗口客户区左上角的偏移与尺寸
ipcMain.on('live-embed-rect', (_e, rect) => {
  lastEmbedRect = rect;
  if (!embedCarrier || embedCarrier.isDestroyed()) return;
  if (embedPip) return;  // v1.13.1：小窗模式下忽略渲染层的播放区坐标上报
  // v1.22：主窗口进全屏会触发 resize → 渲染层上报新 rect，若照常复位会把全屏画面
  // 拉回播放区大小。全屏期间只记 rect（退出时要用），不改承载窗口 bounds。
  if (embedFullscreen) return;
  try {
    const cb = win.getContentBounds();
    embedCarrier.setBounds({
      x: Math.round(cb.x + rect.relX), y: Math.round(cb.y + rect.relY),
      width: Math.round(rect.width), height: Math.round(rect.height),
    });
  } catch (e) {}
  syncOverlayBounds();
});

// 主动停止内嵌播放（切台/离开直播页/退出）
ipcMain.handle('live-embed-stop', async () => { closeEmbed(); return { ok: true }; });

// 排障接口：返回承载窗口句柄与位置，用于检查 mpv 子窗口是否挂对、层级是否正确
ipcMain.handle('live-embed-info', async () => {
  if (!embedCarrier || embedCarrier.isDestroyed()) return { error: 'no-carrier' };
  try {
    const buf = embedCarrier.getNativeWindowHandle();
    const hwnd = buf && buf.length
      ? (buf.length >= 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0)))
      : 0n;
    return {
      hwnd: hwnd.toString(),
      bounds: embedCarrier.getBounds(),
      visible: embedCarrier.isVisible(),
      pipe: embedPipeName,
      childPid: embedChild ? embedChild.pid : null,
      logPath: embedMpvLogPath || null,
      fullscreen: embedFullscreen,   // v1.22
      pip: embedPip,
    };
  } catch (e) { return { error: String(e && e.message || e) }; }
});

// v1.13.7：浮层窗口排障接口。
// 症状「按钮无效」有两种完全不同的根因，必须能区分：
//   ① 浮层窗口根本没显示 / 位置不对 → 看 bounds/visible
//   ② 浮层显示了但鼠标点不到 → 看 alwaysOnTop / ignoreMouseEvents / focusable
// 同时返回 mpv 承载窗口的 ignoreMouseEvents 状态 —— 承载窗口设了鼠标穿透后，
// 可能连带影响同 owner 的兄弟窗口（浮层）的命中测试。
ipcMain.handle('live-overlay-info', async () => {
  const out = { exists: false };
  try {
    if (!overlayWin || overlayWin.isDestroyed()) return out;
    const buf = overlayWin.getNativeWindowHandle();
    const hwnd = buf && buf.length
      ? (buf.length >= 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0)))
      : 0n;
    out.exists = true;
    out.hwnd = hwnd.toString();
    out.bounds = overlayWin.getBounds();
    out.visible = overlayWin.isVisible();
    out.alwaysOnTop = overlayWin.isAlwaysOnTop();
    out.focusable = overlayWin.isFocusable();
    out.opaque = overlayWin.isOpaque();
    out.lastEmbedRect = lastEmbedRect;
    out.overlapWithCarrier = (() => {
      if (!embedCarrier || embedCarrier.isDestroyed()) return null;
      const a = overlayWin.getBounds(), b = embedCarrier.getBounds();
      return {
        overlayInsideCarrier: a.x >= b.x && a.y >= b.y &&
          (a.x + a.width) <= (b.x + b.width) && (a.y + a.height) <= (b.y + b.height),
        carrier: b, overlay: a,
      };
    })();
  } catch (e) { out.error = String(e && e.message || e); }
  return out;
});


// 用外部播放器播放：解码方式用参数指定（硬解优先），超时由播放器自身处理
ipcMain.handle('play-external', async (_e, playerKey, url, decodeMode) => {
  // v1.26.1：退出中拒绝再拉播放器（防孤儿 mpv 后台出声）
  if (appQuitting) return { error: 'quitting' };
  let exe = (PLAYER_CANDIDATES[playerKey] || []).find((p) => { try { return fs.existsSync(p); } catch (e) { return false; } });
  if (!exe) return { error: '未找到播放器：' + playerKey };
  let args;
  if (playerKey === 'mpv') {
    args = ['--hwdec=' + (decodeMode === 'software' ? 'no' : 'auto-safe'),
      '--vo=gpu', '--cache-secs=8', '--profile=fast', url];
  } else if (playerKey === 'vlc') {
    args = ['--avcodec-hw=' + (decodeMode === 'software' ? 'none' : 'any'), url];
  } else {
    args = [url];
  }
  try {
    // 单实例：启动新线路前先关掉上一个播放器窗口，避免换线累积多个 mpv
    killExternalPlayer();
    const child = spawn(exe, args, { detached: true, stdio: 'ignore' });
    child.unref();
    externalChild = child;
    child.on('exit', () => { if (externalChild === child) externalChild = null; });
    return { ok: true, exe };
  } catch (err) { return { error: String(err && err.message || err) }; }
});

// 主动停止当前外部播放器（切回内置/离开直播页/换播放器时调用）
ipcMain.handle('stop-external', async () => { killExternalPlayer(); return { ok: true }; });
// 同时清掉内嵌承载窗口，避免留下空壳窗口
ipcMain.handle('stop-all-players', async () => { killExternalPlayer(); closeEmbed(); return { ok: true }; });

// ---- version --------------------------------------------------------------
ipcMain.handle('app-version', async () => app.getVersion());
// v1.23：追剧更新原生通知（静音系统通知，不抢焦点）
ipcMain.handle('notify', async (_e, opts) => {
  try {
    const o = opts || {};
    if (!Notification || !Notification.isSupported()) return { ok: false, error: 'unsupported' };
    new Notification({ title: String(o.title || '影视舱'), body: String(o.body || ''), silent: true }).show();
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
});

// ---- Stream proxy: bypass CORS for IPTV / HLS ------------------------------
// 根因：绝大多数 IPTV 源不返回 Access-Control-Allow-Origin，Chromium 渲染进程
// 直接 XHR 拉 m3u8/分片会被 CORS 拦截 → 表现为“直播列表匹配不到资源”。
// 方案：主进程起一个本地 HTTP 代理，渲染进程把流地址换成代理地址。
// 主进程用 Node http 请求，不受同源策略限制；m3u8 清单里的分片路径自动重写为代理地址。
const PROXY_PORT = 19871;
let proxyServer = null;

// 记录每个代理地址的“原始基址”，用于重写 m3u8 内的相对路径
function encodeTarget(u) { return Buffer.from(String(u), 'utf8').toString('base64url'); }
function decodeTarget(u) {
  try { return Buffer.from(String(u), 'base64url').toString('utf8'); }
  catch (e) { return ''; }
}

// 重写 m3u8 内容：把所有非注释行（分片/子清单 URL）换成代理地址
function rewriteM3U8(text, baseUrl) {
  const lines = text.split(/\r?\n/);
  const out = lines.map((ln) => {
    const t = ln.trim();
    if (!t) return ln;
    if (t.charAt(0) === '#') return ln;
    let abs;
    try { abs = new URL(t, baseUrl).href; } catch (e) { return ln; }
    if (!/^https?:/i.test(abs)) return ln;
    return 'http://127.0.0.1:' + PROXY_PORT + '/s?u=' + encodeTarget(abs);
  });
  return out.join('\n');
}

function proxyFetch(targetUrl, reqHeaders, res, attempt) {
  attempt = attempt || 0;
  let u;
  try { u = new URL(targetUrl); } catch (e) { res.writeHead(400); res.end('bad url'); return; }
  const mod = u.protocol === 'https:' ? https : http;
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0',
    'Accept': '*/*',
    'Accept-Encoding': 'gzip, deflate',
    'Connection': 'close',
  };
  // 透传 Range（分片拖拽/断点续播）
  if (reqHeaders.range) headers.Range = reqHeaders.range;
  // Referer 用源站同域，部分源做防盗链校验
  headers.Referer = u.protocol + '//' + u.host + '/';

  const opts = {
    method: 'GET',
    hostname: u.hostname,
    port: u.port || undefined,
    path: u.pathname + u.search,
    headers,
    timeout: 15000,
  };
  let gotHeaders = false;
  const doReq = (finalUrl) => {
    const req = mod.request(opts, (r) => {
      gotHeaders = true;
      req.setTimeout(0);
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
        r.resume();
        try {
          const next = new URL(r.headers.location, finalUrl).href;
          // 安全：拒绝跟随到可疑域名
          if (isBlockedUrl(next)) {
            return res.writeHead(403, { 'Access-Control-Allow-Origin': '*' }) && res.end('blocked redirect');
          }
          const nu = new URL(next);
          opts.hostname = nu.hostname; opts.port = nu.port || undefined;
          opts.path = nu.pathname + nu.search;
          headers.Referer = nu.protocol + '//' + nu.host + '/';
          return doReq(next);
        } catch (e) { res.writeHead(302, { Location: r.headers.location }); res.end(); }
        return;
      }
      const ct = String(r.headers['content-type'] || '');
      const isM3U8 = /mpegurl|m3u8/i.test(ct) || /\.m3u8(\?|$)/i.test(finalUrl);
      // 清单：读全量并重写分片地址
      if (isM3U8) {
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => {
          let buf = Buffer.concat(chunks);
          if (/gzip/i.test(String(r.headers['content-encoding'] || ''))) {
            try { buf = zlib.gunzipSync(buf); } catch (e) {}
          }
          const text = buf.toString('utf8');
          const out = rewriteM3U8(text, finalUrl);
          res.writeHead(200, {
            'Content-Type': 'application/vnd.apple.mpegurl',
            'Content-Length': Buffer.byteLength(out),
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-cache',
          });
          res.end(out);
        });
        return;
      }
      // 二进制（ts/m4s/flv/mp4）：透传
      const outHeaders = Object.assign({}, r.headers);
      delete outHeaders['content-encoding'];
      delete outHeaders['transfer-encoding'];
      delete outHeaders['content-security-policy'];
      outHeaders['Access-Control-Allow-Origin'] = '*';
      res.writeHead(r.statusCode, outHeaders);
      r.pipe(res);
    });
    req.on('timeout', () => { req.destroy(new Error('proxy timeout')); });
    req.on('error', (e) => {
      // 首次失败重试一次（部分 IPTV 源首包会挂起）
      if (!gotHeaders && attempt < 2) {
        setTimeout(() => {
          try { if (!res.headersSent) proxyFetch(targetUrl, reqHeaders, res, attempt + 1); }
          catch (e2) { try { res.writeHead(502); res.end('proxy error'); } catch (e3) {} }
        }, 300);
        return;
      }
      if (!res.headersSent) { res.writeHead(502, { 'Access-Control-Allow-Origin': '*' }); }
      res.end('proxy error: ' + (e && e.message));
    });
    req.end();
  };
  doReq(targetUrl);
}

function startProxy() {
  if (proxyServer) return;
  proxyServer = http.createServer((req, res) => {
    // 本地代理只允许 GET/HEAD
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
    let parsed;
    try { parsed = new URL(req.url, 'http://127.0.0.1:' + PROXY_PORT); }
    catch (e) { res.writeHead(400); res.end(); return; }
    const target = decodeTarget(parsed.searchParams.get('u') || '');
    if (!/^https?:/i.test(target)) { res.writeHead(400); res.end('missing target'); return; }
    proxyFetch(target, req.headers, res);
  });
  proxyServer.on('error', () => { proxyServer = null; });
  proxyServer.listen(PROXY_PORT, '127.0.0.1', () => {
    try {
      require('fs').appendFileSync(
        path.join(DATA_DIR, 'proxy.log'),
        'PROXY_LISTEN ' + new Date().toISOString() + ' port=' + PROXY_PORT + '\n');
    } catch (e) {}
  });
}

// 渲染进程请求：把远端流地址换成代理地址
ipcMain.handle('proxy-url', async (_e, url) => {
  if (!/^https?:/i.test(String(url || ''))) return String(url || '');
  return 'http://127.0.0.1:' + PROXY_PORT + '/s?u=' + encodeTarget(url);
});
ipcMain.handle('proxy-bulk', async (_e, urls) => {
  const arr = Array.isArray(urls) ? urls : [];
  const out = {};
  arr.forEach((u) => { if (/^https?:/i.test(String(u || ''))) out[u] = 'http://127.0.0.1:' + PROXY_PORT + '/s?u=' + encodeTarget(u); });
  return out;
});
// 探测某流是否可播（返回状态/类型），用于直播列表标记可用性
ipcMain.handle('probe-stream', async (_e, url) => {
  const target = String(url || '');
  if (!/^https?:/i.test(target)) return { ok: false, error: 'bad url' };
  return new Promise((resolve) => {
    let u;
    try { u = new URL(target); } catch (e) { return resolve({ ok: false, error: 'bad url' }); }
    const mod = u.protocol === 'https:' ? https : http;
    // v1.18：与采集链路对齐——浏览器 UA + 连接池/证书白名单策略。
    // 旧代码直发 okhttp/3.15 且不用 agent，会把用浏览器 UA 才响应的源误判成坏线，
    // 自签名/过期证书白名单域名也会探测失败（同源问题 v1.13.6 已在 httpGet 修过）。
    const req = mod.request({
      method: 'GET', hostname: u.hostname, port: u.port || undefined,
      path: u.pathname + u.search,
      agent: agentFor(u),
      headers: { 'User-Agent': DEFAULT_UA, 'Accept': '*/*', 'Range': 'bytes=0-1023' },
      timeout: 8000,
    }, (r) => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
        r.resume();
        try { return resolve({ ok: true, status: r.statusCode, redirect: r.headers.location, ct: '' }); }
        catch (e) { return resolve({ ok: false, error: 'bad redirect' }); }
      }
      const ct = String(r.headers['content-type'] || '');
      const chunks = [];
      r.on('data', (c) => { if (chunks.length < 6) chunks.push(c); });
      r.on('end', () => {
        const head = Buffer.concat(chunks).toString('latin1');
        resolve({
          ok: r.statusCode >= 200 && r.statusCode < 400,
          status: r.statusCode, ct,
          isM3U8: /#EXTM3U/.test(head) || /mpegurl/i.test(ct),
          isHtml: /<html|<!DOCTYPE/i.test(head),
          is404: /404|没有配置任何服务器|not found/i.test(head),
        });
      });
    });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: 'timeout' }); });
    req.on('error', (e) => resolve({ ok: false, error: String(e && e.message || e) }));
    req.end();
  });
});

app.on('before-quit', () => {
  // v1.26.1：先立「退出中」标记——此刻起渲染层若因 end-file 触发自动换源而请求
  // 拉起新播放器，一律拒绝，杜绝「杀掉旧 mpv → 自动换源又拉新 mpv → 退出后孤儿出声」。
  appQuitting = true;
  // 关闭壳时一并结束由本壳启动的外部播放器，避免关掉应用后 mpv 仍在后台播、有声音
  // v1.26.1：退出路径同步杀，确保主进程退出前 mpv 已死
  killExternalPlayer(true);
  // v1.12：同时销毁内嵌承载窗口与内嵌的 mpv
  try { closeEmbed(true); } catch (e) {}
  // v1.13.5：销毁右下角浮层窗口。
  // ⚠️ 必须显式销毁：浮层是独立 BrowserWindow，若残留则 window-all-closed 永不触发，
  // 主窗口关掉后应用会变成「看不见但进程还在」的僵尸状态。
  try { if (overlayWin && !overlayWin.isDestroyed()) overlayWin.destroy(); } catch (e) {}
  overlayWin = null;
  if (proxyServer) { try { proxyServer.close(); } catch (e) {} }
});
// v1.26.1：will-quit 再兜底清扫一遍——before-quit 与真正退出之间渲染层仍可能
// 抢先发来 live-embed/play-external（已被 appQuitting 拒绝），这里再扫一次确保无残留。
app.on('will-quit', () => {
  killExternalPlayer(true);
  try { closeEmbed(true); } catch (e) {}
});

// ---- 自检入口 --------------------------------------------------------------
// 触发方式（任一）：环境变量 MSHELL_SELFTEST=1，或命令行含 selftest 字样。
// 放在文件末尾，确保 PROXY_PORT / startProxy / httpGet 均已初始化。
const SELFTEST_ON = process.env.MSHELL_SELFTEST === '1'
  || process.argv.some((a) => /selftest/i.test(a))
  || (process.argv.join(' ').indexOf('selftest') >= 0);
if (SELFTEST_ON) {
  app.whenReady().then(() => {
    try {
      fs.writeFileSync(path.join(DATA_DIR, 'selftest.log'),
        'SELFTEST_ON argv=' + JSON.stringify(process.argv) + ' env=' + process.env.MSHELL_SELFTEST + '\n', 'utf8');
    } catch (e) {}
    startProxy();
    setTimeout(() => runSelfTest(), 900);
  });
}

