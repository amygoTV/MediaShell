'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// v1.13.7：浮层动作订阅的单例 handler（避免监听器累积，见 onLiveOverlayAction）
let overlayActionHandler = null;
// v1.22：内嵌全屏状态（Esc 退出时主进程通知）的单例 handler
let embedFsHandler = null;
// v1.24：内嵌 mpv 播放事件（end-file）的单例 handler
let embedEventHandler = null;

contextBridge.exposeInMainWorld('MediaShell', {
  // ---- 用户配置存储（订阅 / 设置 / 备份 / 重置）----
  getSubscription: () => ipcRenderer.invoke('get-subscription'),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (patch) => ipcRenderer.invoke('save-settings', patch),
  saveSubscription: (cfg) => ipcRenderer.invoke('save-subscription', cfg),
  hasSubscription: () => ipcRenderer.invoke('has-subscription'),
  storeInfo: () => ipcRenderer.invoke('store-info'),
  exportBackup: (payload) => ipcRenderer.invoke('export-backup', payload),
  importBackup: () => ipcRenderer.invoke('import-backup'),
  resetUserData: () => ipcRenderer.invoke('reset-userdata'),

  // ---- 本地文件（辅助）----
  readConfig: (name) => ipcRenderer.invoke('read-config', name),
  listConfigs: () => ipcRenderer.invoke('list-configs'),
  saveConfig: (name, content) => ipcRenderer.invoke('save-config', name, content),
  httpGet: (url, headers, timeout) => ipcRenderer.invoke('http-get', url, headers, timeout),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  openWithPlayer: (url, title) => ipcRenderer.invoke('open-with-player', url, title),
  detectPlayers: () => ipcRenderer.invoke('detect-players'),
  playExternal: (playerKey, url, decodeMode) => ipcRenderer.invoke('play-external', playerKey, url, decodeMode),
  stopExternal: () => ipcRenderer.invoke('stop-external'),
  stopAllPlayers: () => ipcRenderer.invoke('stop-all-players'),
  // v1.12：直播内嵌播放（mpv --wid 挂进壳内播放区，不再弹出独立窗口）
  liveEmbed: (playerKey, url, decodeMode, rect) => ipcRenderer.invoke('live-embed', playerKey, url, decodeMode, rect),
  liveEmbedStop: () => ipcRenderer.invoke('live-embed-stop'),
  liveEmbedRect: (rect) => ipcRenderer.send('live-embed-rect', rect),
  liveEmbedCmd: (cmd) => ipcRenderer.invoke('live-embed-cmd', cmd),
  liveEmbedQuery: (prop) => ipcRenderer.invoke('live-embed-query', prop),
  liveEmbedInfo: () => ipcRenderer.invoke('live-embed-info'),
  // v1.13.7：浮层窗口排障（bounds/visible/alwaysOnTop/与承载窗口的重叠关系）
  liveOverlayInfo: () => ipcRenderer.invoke('live-overlay-info'),
  liveEmbedPip: (on) => ipcRenderer.invoke('live-embed-pip', on),
  // v1.22：让承载窗口（父）铺满屏幕，mpv 子窗口随之全屏；不再依赖 mpv 自己的 fullscreen 属性
  liveEmbedFullscreen: (on) => ipcRenderer.invoke('live-embed-fullscreen', on),
  onLiveEmbedFullscreenChanged: (cb) => {
    if (typeof cb !== 'function') return;
    if (embedFsHandler) {
      try { ipcRenderer.removeListener('live-embed-fullscreen-changed', embedFsHandler); } catch (e) {}
    }
    embedFsHandler = (_e, on) => { try { cb(!!on); } catch (err) {} };
    ipcRenderer.on('live-embed-fullscreen-changed', embedFsHandler);
  },
  // v1.24：mpv 断流/播放结束 → 渲染层自动换源（单例订阅，避免重复进直播页累积）
  onLiveEmbedEvent: (cb) => {
    if (typeof cb !== 'function') return;
    if (embedEventHandler) {
      try { ipcRenderer.removeListener('live-embed-event', embedEventHandler); } catch (e) {}
    }
    embedEventHandler = (_e, payload) => { try { cb(payload || {}); } catch (err) {} };
    ipcRenderer.on('live-embed-event', embedEventHandler);
  },
  // v1.13.5：右下角浮层按钮 → 主窗口渲染层（'fullscreen' | 'pip'）
  // v1.13.7：原来每次调用都 ipcRenderer.on 注册一个新监听且永不移除，
  // 而 bindLiveControls() 每次进直播页都会调一次 → 监听器累积，
  // 一次点击触发 N 次 liveTogglePiP/liveToggleFullscreen → 偶数次时状态来回切，
  // 表现为「按钮点了没反应」。改为**单例订阅**：重复调用只替换回调，不再叠加监听器。
  onLiveOverlayAction: (cb) => {
    if (typeof cb !== 'function') return;
    if (overlayActionHandler) {
      try { ipcRenderer.removeListener('live-overlay-action', overlayActionHandler); } catch (e) {}
    }
    overlayActionHandler = (_e, action) => { try { cb(action); } catch (err) {} };
    ipcRenderer.on('live-overlay-action', overlayActionHandler);
  },
  proxyUrl: (url) => ipcRenderer.invoke('proxy-url', url),
  proxyBulk: (urls) => ipcRenderer.invoke('proxy-bulk', urls),
  probeStream: (url) => ipcRenderer.invoke('probe-stream', url),
  // 同步版本：供 hls.js xhrSetup 内部改写请求地址使用
  // 注意：主进程用 base64url 解码，这里必须用同一编码（- / 替代 + /）
  localProxy: (url) => {
    const u = String(url || '');
    if (!/^https?:/i.test(u)) return u;
    // 本地代理已是代理地址，直接放行
    if (/^https?:\/\/127\.0\.0\.1:/i.test(u)) return u;
    try {
      const b64 = btoa(unescape(encodeURIComponent(u)))
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      return 'http://127.0.0.1:19871/s?u=' + b64;
    } catch (e) { return u; }
  },
  appVersion: () => ipcRenderer.invoke('app-version'),
  // v1.23：追剧更新原生通知
  notify: (opts) => ipcRenderer.invoke('notify', opts),
});
