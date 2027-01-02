# 影视舱 MediaShell

一个适合**电脑大屏观看**的影视资源桌面壳软件，基于 Electron + 原生 JS 实现，内置本仓库的影视仓/电视直播配置，开箱即用。

## 版本

### v1.26.1
- **修「程序退出后后台还有声音」**：退出时旧 mpv 被 taskkill → 渲染层收到 `end-file` → v1.24/1.26 的自动换源逻辑又拉起一个新 mpv → 应用退出后新 mpv 成孤儿，继续后台出声。修复四层：`before-quit` 首行立 `appQuitting` 标记，`live-embed`/`play-external` 两个 IPC 在退出中一律拒绝；退出路径 `taskkill` 改 `spawnSync` 同步杀，杜绝主进程先退、taskkill 未及执行的竞态；新增 `will-quit` 兜底再清扫一遍；渲染层对 `quitting` 错误静默停止，不换线也不回退独立窗口。
- 测试：新增 `test_v1261.js` 14/14；`test_v126.js` 19/19、`test_v1252.js` 15/15、`test_v124.js` 28/28 全绿。普通运行路径仍为异步 taskkill，换线不被阻塞。

### v1.26.0
- **直播画面卡住自动换源**：已起播后若画面冻住或反复缓冲，mpv 既不 `core-idle` 也不 `eof-reached`，旧轮询只看这两项会一直不处理。现轮询新增 `time-pos` 与 `paused-for-cache`：已起播后 `time-pos` 连续 **6 秒**无前进（含回退/不动），或 `time-pos` 不可读（缓冲）持续 6 秒，即判「画面卡住 / 缓冲卡住」并自动换下一条线路；用户暂停、换源冷却期、起播期不误判，暂停/换台会清空基准。
- **换源策略优化**：全部线路都试过仍失败不再永久停住——自动轮转重试（退避 4s→8s→16s→30s 封顶，按轮次累计）；出画面成功、手动切台/点线路即清零退避；手动切台同时清掉旧换源冷却，新频道立即进入检测；离开直播页/切台会取消待执行的轮转定时器。
- 测试：新增 `test_v126.js` 19/19（假时钟行为级：卡住 6s 换源、正常前进 12s 不换、暂停不判卡、缓冲卡住换源、全坏台轮转退避 4s/8s、手动切台重置）；`test_v1252.js` 版本断言改为不低于；17 套件共 416 项全绿。

### v1.25.2
- **修自动换源误杀慢起播源（「有些直播源无法播放」根因）**：mpv 启动后到首帧前 `core-idle` 一直为 `true`（实测 tsfile 类源首帧 5~21s，首片缺 SPS/PPS 报 `non-existing PPS 0 referenced`），而 v1.24 轮询在宽限期内连续 2 次（约 3s）就判死换源，能播的慢源 3 秒被切走，「换源超时」设置形同虚设。改为：**启动期（尚未观测到 `core-idle=false`）宽限期内只等不判死，等满「换源超时」仍无画面才换线**；出过画面后再按「连续 3 次 4.5s 无画面」判中断。换源超时上限放宽到 30s（新增 30s 选项），提示文案同步改为「起播等待上限」。
- 新增 `test_v1252.js` 15/15（假时钟行为级验证宽限期内不误杀、满期换线、播放中 3 次判中断）；`test_v124.js` 适配新时序并断言 3.6s 不误杀；16 套件共 397 项全绿。

### v1.25.1
- **修 ESC 仍退出软件（主进程栈溢出崩溃）**：v1.25 已在 mpv 侧用 `ESC ignore` + `--input-vo-keyboard=no` 拦住 quit，但全屏按 ESC 时 Electron 派发 `leave-full-screen` → 回调调 `setEmbedFullscreen(false)` → 其中先 `win.setFullScreen(false)` 再翻转 `embedFullscreen`，导致 `leave-full-screen` 再次被触发并无限递归，主进程抛 `RangeError: Maximum call stack size exceeded` 直接崩溃（任务栏图标消失、mpv 残留）。现改为状态先翻转、加 `embedFsSyncing` 重入守卫与幂等短路，彻底切断递归。
- 同步修正 `test_v125.js` 写死的版本断言为「不低于 1.25.0」；新增 `test_v1251.js` 14/14（行为级模拟同步 leave-full-screen 重入），15 套件共 370 项全绿。目录版实机复现验证 ESC 后软件与 mpv 均存活；单文件便携版同步升级到 1.25.1。
- 便携版打包链修复：`electron-builder.yml` 的 `extraResources.to` 去掉多余 `resources/` 前缀（原配置把 mpv/seed 错打到 `resources/resources/*`）；`scripts/apply_icon.js` 在 afterPack 阶段按 Electron 28 格式重写 `app.asar`（pickle `(4,n+8,n+4,n)`、无对齐填充、SHA256 blocks），修掉 electron-builder 24.13.3 内置 asar 打包器产物无法被 Electron 28.3.3 解析的问题。

### v1.25.0
- **ESC 只退全屏、不再退出软件**：根因是 mpv 内置默认键位 `ESC quit`（代码注释误写成 `ESC → cycle fullscreen`），而自定义 `input.conf` 只屏蔽了 `q/Q`；全屏时焦点在 mpv `--wid` 子窗口，按 ESC 直接把 mpv 进程杀掉、留下全屏置顶空壳。现 `input.conf` 加 `ESC ignore`、mpv 启动参数加 `--input-vo-keyboard=no`、进全屏后把键盘焦点交还 Electron 主窗口，ESC 由 `leave-full-screen` + 单例 keydown 监听器（只请求退全屏、不做 toggle）幂等处理；mpv 意外退出时自动收掉全屏并同步渲染层。
- **直播换源超时可视化设定**：直播工具栏新增「换源超时」下拉（5/8/12/15/20 秒，默认 8s），落盘 `ms_live_timeout` 与 `settings.liveTimeout`。该值控制起播宽限期 `graceMs`（期内连续 2 次 1.5s 轮询无画面即换源、之后连续 3 次才换）；换源冷却固定 3s。
- 测试：新增 `test_v125.js` 15/15，13 套件共 356 项全绿；21 文件 asar integrity 全通过。

### v1.24.0
- **直播自动换源**：旧实现只在外部播放器启动报错时换线，内嵌 mpv 启动后立即报告「已在播放区播放」，死链/断流不会检测。现主进程解析 mpv IPC 的 `end-file` 事件（过滤主动停播 quit/stop/redirect）并经 `live-embed-event` 转发；渲染层轮询 `core-idle`/`eof-reached` 作兜底（启动宽限期 2 次 3s 判死、播放中 3 次 4.5s 抗短暂缓冲）；内嵌启动失败也先自动换线。换线按播放会话累积 `tried` 单向推进（修来回跳），带 3s 冷却窗口与播放 token 防迟到事件误触发；直播工具栏提供「自动换源」开关（默认开，落盘 `ms_live_auto_switch`）。
- **直播页右侧常驻文字移除**：删除底部 `.live-hint`、播放区中央「播放器未启动」说明与常驻 `#liveMsg` 文案，故障/换源改走 2.2s 自动消失的 toast；只保留动态播放状态胶囊与操作控件。
- 测试：新增 `test_v124.js` 27/27（含真实行为级轮询断流/事件换线），12 套件共 341 项全绿；21 文件 asar integrity 全通过。

### v1.23.0
- **拼音首字母搜索**：GB2312 一级汉字 3755 字按区位生成首字母分组表（11KB 内嵌，零外部依赖，未收录字用 `?` 通配）；海报渲染顺手把片名喂进本地索引 `ms_py_index`（持久化、重启有效）。输入 2~12 个纯字母时先反查最多 7 个候选片名，按「候选词 × 站点」以并发上限 4 查询，并用拼音匹配过滤结果，避免打爆采集站或返回无关片名。
- **追剧更新提醒**：详情页「＋ 追剧」按钮 + 独立「追剧」页 + 更新角标；沿用影视仓规格（启动 45s 后首轮、6h 一轮、1 部并发、35s 超时、离开首页即停），详情集数增加时 toast + 静音系统通知（`notify` IPC）+ 标红「有更新」；设置面板提供开关与「立即检查」。
- **聚合分类不能翻页 → 全量加载下滑查看**：`fetchChildrenAll()` 全量抓取全部子类（不再截断 24/40/8），`renderAggregatedAll()` 每批渐进追加新海报节点（不重建已加载图片），`loadCategoryPage` 与 `openCategory` 两条聚合路径统一走全量加载，底部提示「已全量加载 X 部 · 滚轮下滑查看」。
- 测试：smoke 71/71、v122 44/44、**v123 32/32**（11 套件共 293 项全绿）；21 文件 asar integrity 全通过。

### v1.22.0
- **修直播「全屏」按钮点了画面不变**：内嵌 mpv 是承载窗口的 `--wid` 子窗口，承载窗口尺寸恰好等于播放区；旧实现给 mpv 发 `set fullscreen yes` 会被父窗口裁回播放区。改为新增 `live-embed-fullscreen` IPC，让承载窗口按显示器 `bounds` 铺满 + 主窗口一起进全屏，mpv 子窗口随 `WM_SIZE` 自动全屏；Esc（`leave-full-screen`）与双击画面都能退出，区外按钮同步显示「退出全屏」。
- **按用户要求把按钮移出画面**：不再创建/显示贴在画面右下角的浮层，全屏/小窗按钮常显在播放区下方的区外工具栏（原生子窗口盖住区内 DOM，浮层既挡画面又在全屏时失效）。
- **修部分分类「更多」页无法翻页**：`loadCategoryPage` 原本只在「全部资源」分支渲染翻页按钮，带 `tid` 的具体分类只显示一行说明；且 `fetchCategoryList` 丢掉了 `pagecount/total`。现新增 `fetchCategoryPage()` 返回分页信息、统一 `renderCatPager()`，聚合结果明确标注不支持翻页，翻页后回到内容顶部。
- **修 `$$` 忽略作用域参数**：定义为 `(s) => document.querySelectorAll(s)`，但 20+ 处调用传了第二个容器参数并被静默忽略，导致误绑定文档内其它同名节点（点集数/删历史可能串行）。
- 测试：smoke 71/71、v120 51/51（版本断言改为「不低于」）、**v122 44/44**（新增专项）；三处 IPC 链路（main/preload/app）与 21 文件 asar integrity 均校验通过。

### v1.21.0
- **真·便携版**：拷到别的电脑就能用。修掉「本机好用、换机即空壳」的三重叠加根因：① 数据目录不再回落 `D:\MediaShell\userdata`，便携版只跟 exe 走（`PORTABLE_EXECUTABLE_DIR` → exe 同级 `userdata`，不可写时退 `%LOCALAPPDATA%\MediaShell`）；② 内置 mpv 到 `resources/players`，不再依赖本机绝对路径；③ 首启从 `resources/seed` 播种订阅与设置。
- 新增 `seedUserData()`、`ensureWritableDir()`；`electron-builder.yml` 增加 `extraResources`；`scripts/test_datadir_v1201.js` 7/7。
- 产物 `MediaShell-1.21.0-portable.exe`（103,648,704 字节，MD5 `76CE5207213FDE7057ED62F9A8A6E88B`）已发布 Release。

### v1.20.2 / v1.20.1
- **浮层按钮层叠穿透修复**：ArtPlayer 的 `.art-video-player` 不建立层叠上下文，其子层 `.art-video`(z=10)/`.art-bottom`(z=60) 压过 `#playerFloatActions`(z=8)。改 `z-index:200` + opacity 0.85 + drop-shadow。
- **便携版数据目录**：NSIS portable 解压到 `%TEMP%\MediaShellData` 后 `process.execPath` 指向临时副本，改用 NSIS 注入的 `PORTABLE_EXECUTABLE_FILE`/`PORTABLE_EXECUTABLE_DIR`。
- 分发链规则：目录版只需换 `resources/app.asar`，单文件便携版代码内嵌 exe 必须重打包。

### v1.20.0
- **分类四路候选展开** `resolveCatTids()`：修掉闪电站 59 分类全扁平、父类 `t=2` 返回空导致的「电视剧分类匹配不到资源」；新增分类缓存（TTL 5 分钟）、多站兜底合并。
- **主进程硬墙钟超时** `armHard()/clearHard()`：`req.setTimeout()` 收到响应头后失效，body 卡住会挂 105s+，改为定时器 `req.destroy()`。
- **单片级片头片尾跳过设置**：优先级 单片 > 全局 > 默认，右下浮层 `⏱` 按钮 + 配置弹窗。
- 数据目录规则改为 exe 同级 `userdata`（`MSHELL_DATA` 可覆盖）。实测 D 盘部署版逐站「电视剧」海报全部正常。

### v1.19.0
- 音量/倍速记忆（`ms_play_prefs`，250ms 节流落盘）、缓冲提示（`waiting` 延迟 300ms 显示、`playing` 立即隐藏）、片尾自适应 `effectiveOutro()`。
- 测试 smoke 71 + v119 30 + CDP 13 全绿。

### v1.18.0
- hls.js 1.5.17 → **1.7.4**，去掉强制最高码率改自动 ABR + 可选画质档；修通 Referer 链路（`siteReferer()`）；mpegts.js 1.8.2 懒加载补 FLV 点播（失败换线再回退 mpv）；点播线路健康换线；`probe-stream` UA 统一为浏览器 UA。

### v1.17.0
- 移植影视仓三项机制：失败源降级休息（SourceBench，3 轮/30min/双通道）、配置刷新四态 `classifyCfgRefresh()`、详情落盘缓存（40 部/3 天/原子写）。

### v1.16.0 / v1.15.0 / v1.14.0
- v1.16 启动提速 + 点播上下集/跳过片头交互增强；v1.15 接口解析提速（渐进搜索）；v1.14 真续播（历史进度写 `pos` 后打开时跳进度）+ 点播失效自动换线。

### v1.13.7
- **修复直播右下角浮层按钮「点了没反应」**：v1.13.5 的浮层窗口设了 `focusable: false`，Windows 会给它加 `WS_EX_NOACTIVATE` 扩展样式，该样式使窗口**不参与鼠标命中测试** → 点击直接穿透到下层，浮层页面收不到任何指针事件（实测 click/down 计数为 0）。改为 `focusable: true` 后点击正常。
- **顺带修掉监听器累积**：preload 的 `onLiveOverlayAction` 每次调用都 `ipcRenderer.on` 注册新监听且永不移除，而 `bindLiveControls()` 每次进直播页都会调一次 → 监听器越积越多，一次点击触发 N 次切换，偶数次时状态来回切，同样表现为「没反应」。改为**单例订阅**（重复调用先 `removeListener` 再挂）。
- 新增自动化测试基础设施：`MSHELL_CDP_PORT` 环境变量开启 Chromium 远程调试端口，可用 CDP 驱动真实应用（进直播页、触发播放、读浮层状态）；`scripts/overlay_click_test.py` 用 Win32 `SetCursorPos` + `mouse_event` 做**真实物理点击**（Electron 的 `sendInputEvent` 是进程内注入，绕过 Windows 命中测试，查不出这类问题）；`tools/overlay_click_probe.js` / `overlay_mouse_probe.js` 做浮层链路分段定位。
- 实测验证：物理点击「⛶ 全屏」→ `liveState.fullscreen=true`、mpv `fullscreen=true`；物理点击「⧉ 小窗」→ `pip=true`、承载窗口缩到右下角 480×270。
- `smoke_test.js` 新增 3 条断言，共 **55/55** 通过。

### v1.13.6
- **修复「光速影视 / 虎牙采集」在应用里全是空的**：实测这两个站的服务端证书是**自签名且已过期**（subject/issuer 均为 `C=cn,ST=sh,...,CN=sh,emailAddress=sh@sh.com`，有效期 2024-04-29 ~ 2025-04-29，已过期约 19 个月）。任何严格校验的客户端都会被拒 —— Node `https` 报 `certificate has expired`、Electron `net` 报 `net::ERR_CERT_AUTHORITY_INVALID`；而 curl/openssl 有时命中 Cloudflare 边缘节点的正规证书，所以「浏览器能开、壳里是空的」。**数据其实还在**（光速 total=119106、虎牙 total=118031）。处理：按域名白名单 `INSECURE_CERT_HOSTS` 跳过证书校验，其余域名仍严格校验，不整体削弱安全性。
- **顺带修掉 UA 问题**：全项目 8 处都用 `okhttp/3.15` 覆盖了默认浏览器 UA，而**虎牙在该 UA 下直接超时**（Chrome UA 才返回 JSON）。现在在 `httpGet` 里把 `okhttp/3.15` 视为「未指定」统一回落到浏览器 UA，一处改动全局生效。
- **补安全黑名单**：实测虎牙域名被劫持时会 302 跳博彩落地页（测到 `iiwbo32.qjxns.com`、`133251.online` 两种）。原黑名单不含这些域名会漏过 → 显式加入 `qjxns.com`；`online` 顶级域原规则已能拦截。跳转被拦后提示「已被阻止」，不会真跳过去。
- 实测修复后 **7/7 站点全部正常**：光速 119106、虎牙 118031、红牛 118515、量子 165113、闪电 126016、淘片 list=30。
- 新增 `tools/net_probe.js`（单站连通性）与 `tools/net_stat2.js`（多站成功率统计），用真实 Electron `net` 模块测，与应用链路一致。
- `smoke_test.js` 新增 3 条断言，共 **52/52** 通过。

### v1.13.5
- **直播「全屏 / 小窗」按钮浮到画面右下角**：新增独立置顶浮层窗口（`overlay.html` + 主进程 `ensureOverlay/syncOverlayBounds/showOverlay`），按钮半透明贴在直播画面的右下角。因为承载窗口尺寸恰好等于播放区矩形，区内 DOM 必然被原生 mpv 子窗口盖住（v1.13.1 的坑），纯 DOM 方案做不到「浮在画面上」，必须另开浮层窗口。浮层 `parent` 到主窗口（不浮到别的应用上）+ `alwaysOnTop('screen-float')`（层级高于承载窗口）。播放时显示、停播/进小窗时隐藏、退出时显式销毁（否则 `window-all-closed` 不触发 → 僵尸进程）。区外那份工具栏降级为浮层创建失败时的兜底。
- 浮层位置随播放区几何变化同步；主进程移动/缩放时一起跟随。
- **修掉一个浮层定位 bug**：首次播放的时序是「先 `live-embed`(带 rect) → 后 `live-embed-rect` 上报」，而浮层定位读的 `lastEmbedRect` 原本只在后者赋值 → 定位时为 null，浮层会停在默认位置（实测偏到主窗口左上角附近）。现在 `live-embed` 里先存一份 rect。
- 新增 `tools/overlay_probe.js` 浮层专项自测：真实 Electron 下建「主窗口 + 承载窗口 + 浮层」同构窗口树，逐项验证定位/层级/可见性/页面渲染/IPC 通路，**8/8 通过**（该自测真抓出了上面那个定位 bug）。
- `smoke_test.js` 新增 5 条断言，共 **49/49** 通过。

### v1.13.4
- **修复「资源点进去跟海报对不上」**：详情接口参数用错了——苹果CMS 查详情的标准参数是 `ids`，旧代码传的是 `id`，站点会**直接忽略该参数**、返回首页最新 20~30 条，于是取 `list[0]` 拿到的是完全不相干的第一条（实测搜索「仙侠」5 条，点进去全部显示「代考风暴」）。改为主用 `ids`、回退 `id`，并**校验返回的 `vod_id` 与请求一致**；详情确实取不到时明确提示「详情加载失败」，不再拿首页数据冒充。该修复同时作用于首页/分类/搜索所有入口。
- 实测修复前后：旧逻辑正确率 0/5，新逻辑 5/5。
- `smoke_test.js` 新增 2 条断言（详情用 ids + id 一致性校验 / 失败不冒充），共 **44/44** 通过。

### v1.13.3
- **修复「搜索找不到资源」**：旧版只搜当前选中站点，默认站（api.guangsuapi.com）整站返回空时就显示「没有找到」，而其它站其实有结果也不去搜。改为**在所有可用 CMS 站并发搜索**（当前站优先、按 api 去重、逐站超时 8s、整体 12s 上限），汇总去重后展示，每条结果记住来源站，点海报用对应站打开详情。实测「仙侠」：光速/虎牙空、红牛 5 条、淘片 2 条，新版能全部汇总出来。
- **直播「全屏 / 小窗」按钮真正移到播放区下方**：`style.css` 里旧的 `.live-tools{position:absolute;top:14px}` 规则覆盖了文档流布局，把按钮拽回被 mpv 窗口遮住的右上角；删除该冲突规则。
- `smoke_test.js` 新增 3 条断言（多站搜索 / 来源站打开 / 直播工具栏无 absolute 覆盖），共 **42/42** 通过。

### v1.13.2
- **修复点播播放器初始化失败**（`option.contextmenu.0.html require 'string' or 'Element' type`）：v1.13.0 加右键菜单时只传了 `name`，而 ArtPlayer 的 contextmenu schema 要求 `html`（string|Element）必填，`name` 只是可选显示名——构造函数在 option 校验阶段直接抛错，导致点播完全起不来。改为传 `html: '打开系统播放器'`。
- **点播「全屏 / 小窗」按钮移到播放区下方**：从顶栏 `player-actions` 移到播放区下方的独立工具栏（`.player-tools`），与直播页布局一致，避免和 ArtPlayer 自带控制栏的全屏按钮重叠。绑定不变。
- `smoke_test.js` 新增 contextmenu 合法性与按钮位置断言，共 **39/39** 通过。

### v1.13.1
- **修复直播页「全屏 / 小窗」按钮消失**：v1.12 做 mpv 内嵌时把播放区内的按钮全移走（原生 mpv 子窗口会盖住区内 DOM），但区外没补回来——`bindLiveControls()` 绑定的 `#btnLiveFullscreen`/`#btnLivePiP` 在 HTML 里根本不存在，等于绑了个空气。本次在播放区**下方**（区外、不会被原生窗口盖住）新增一行工具栏放这两个按钮。
- **小窗改成真正的画中画**：内嵌 mpv 下 `#liveVideo` 是隐藏的、没在播，HTML video PiP 用不了。改为主进程把 mpv 的**承载窗口置顶 + 缩到屏幕右下角**（480×270），mpv 子窗口跟着缩放、画面连续不重启；再点「小窗」还原。小窗期间暂停播放区坐标同步，避免主窗口移动把小窗拉回；全屏时若在小窗模式会先自动还原。
- `smoke_test.js` 新增小窗用例，共 **37/37** 通过；store 11/11。

### v1.13.0
- **点播播放器换成 ArtPlayer 5.4（参考 TVBox Desktop 的内置播放器）**：原生 `<video>` + 自写控制条改为 ArtPlayer，获得完整控制栏（播放/进度/时间/音量/网页全屏/全屏）+ 设置菜单（倍速/画面比例/翻转）+ 快捷键（空格暂停、方向键快进/音量）+ 右键菜单（含「打开系统播放器」）。弹幕层、选集切换、观看进度写历史、右上角系统播放器按钮全部保留；旧自写控制条隐藏但代码保留可回退。新增依赖 `vendor/artplayer.min.js`（134KB，本地打包不依赖 CDN）。
- **HLS 加载优化（移植 TVBox `makeM3u8Loader`）**：`abrEwmaDefaultEstimate=4e6`（多档源不再从最低码率起播糊好几秒）；`MANIFEST_PARSED` 时按 `height*1e6+bitrate` 手动选最高档，起播即高清；fatal 错误分级恢复（网络错误 `startLoad()`、媒体错误 `recoverMediaError()`，限 2 次）；`xhrSetup` 注入 Referer 应对采集站防盗链。保留原有「大缓冲抗抖动」（maxBufferLength 24 / maxMaxBufferLength 60）。
- **直播线路体检增强（TVBox `live-health` 思路）**：探测结果按 URL 缓存 6 小时（`ms_live_health_v1`）；点频道时若该频道无新鲜缓存，只现场探这一条频道的几条线路（懒体检）而非全量；启动失败自动切下一条可用线路（标记坏线 → 按 good 优先递归重试），全部失败才停留错误提示。「检测线路」按钮仍强制全量重探。
- **直播 mpv 内嵌播放链路未改动**：FLV/TS 仍需 mpv 硬解，ArtPlayer 只用于点播，不碰 `--wid` 内嵌承载窗口。
- `smoke_test.js` 新增 5 个用例，共 **36/36** 通过。

### v1.12.0
- **直播画面内嵌到壳内播放区，不再弹出 mpv 独立窗口**：改用 mpv 的 `--wid=<HWND>` 把视频窗口挂成 Electron 原生子窗口，承载窗口尺寸/位置与播放区实时对齐（跟随主窗口移动、缩放、最大化）。实现要点：
  - **承载窗口必须 `transparent: true` 且绝不能 `loadURL`**。一旦加载任何页面，Chromium 会在承载窗口里创建 `Chrome_RenderWidgetHostHWND` 渲染层，它会盖住 mpv 的原生子窗口 → 播放区全黑。用 4 变体并行对照（A 普通 / B 透明+about:blank / C 透明+不加载 / D 离屏）实测确认：**只有「透明 + 不加载任何 URL」能让 mpv 视频窗口直接可见**。
  - **坐标系修正**：`getBoundingClientRect()` 返回的是相对**客户区**的 CSS 像素，而窗口坐标原点在边框左上角 —— 原用 `getBounds()` 导致整体偏移一个标题栏（实测 x=8 / y=31），改为 `getContentBounds()` 后画面精确贴合播放区。
  - **鼠标穿透**：承载窗口 `setIgnoreMouseEvents(true, {forward:true})`，点击落到主窗口渲染层，再通过 mpv IPC 管道（`--input-ipc-server`）转发 `pause` / `fullscreen` 等命令，单击暂停、双击全屏照常可用。
  - **状态条移到播放区外**：原生承载窗口会盖住播放区内所有 DOM，因此播放状态提示改放到区外一行（「▶ 播放中 · mpv 硬解内嵌」/「⏸ 已暂停」），暂停瞬间的画面文字提示交给 mpv 自己的 OSD（`show-text`）。
  - **状态双向同步**：壳内每 1.5s 通过 IPC `get_property` 读 mpv 的真实 `fullscreen` / `pause`，用户按 ESC 退全屏后状态条立刻跟着变，不会误导。
  - **键位自定义**：改用 `--input-conf` 保留 mpv 内置键位（ESC 退出全屏、空格暂停），同时禁掉 `q`/`Q` 直接退出进程（避免误关整条直播），并让 `MBTN_LEFT_DBL` 切换全屏。
- **硬解与格式支持不变**：仍走 mpv `--hwdec=auto-safe --vo=gpu`（实测 d3d11va 硬解生效），FLV / TS 等 Chromium 解不了的格式照常可播；VLC / PotPlayer 不支持 `--wid`，自动回退到独立窗口。
- **单实例与退出清理**：切台/换线先关掉旧的承载窗口与 mpv 进程（`taskkill /T /F`），退出应用不残留后台声音。
- **排障能力**：mpv 每次启动写一份带时间戳的日志（`%TEMP%\MediaShell\mpv-embed-*.log`，只保留最近 5 份）+ 参数摘要（`mpv-embed-index.log`）；新增 `live-embed-info` 接口可查承载窗口句柄与位置。注意日志必须落纯 ASCII 路径 —— mpv 用 ANSI 文件 API，路径含中文会静默失败。
- `smoke_test.js` 新增 5 个内嵌播放用例（播放区几何采集 / 状态条 / OSD 反馈 / 双击全屏恢复播放），共 **31/31** 通过。

### v1.9.5
- **修复选线算法**：`pickBestLine` 原纯按响应速度排序，导致 sites=1 的空壳垂直线路（短剧/课堂/赛事，体积小、CDN 命中快 ~180ms）总比主线路（~280ms）快而被选中 → 站点列表几乎为空、直播源指向失效的 `PlatformLive.txt`/旧 TXT → 表现为「多仓解析混乱 + 直播无法播放」。改为**质量优先**：站点数降序 → 有效直播源（非 PlatformLive 的 m3u/txt）降序 → 速度升序。实测连续 3 轮稳定选中 sites=107 的摸鱼儿主线路。
- `smoke_test.js` 测试框架改为串行（共享 mock 不再互相覆盖），新增 2 个选线用例，共 **17/17**。

### v1.9.4
- **修复 M3U 直播源同名频道拆成多条**：订阅直播源现为 `TVLives_v2.m3u`，一个 `#EXTINF` 后跟多条 URL（同频道多线路）。原 `parseM3U` 每遇一条 URL 就新建一个 item，导致 CCTV-1 变成 4 个同名频道、左下角无法切换线路、超时切流失效。重写 `parseM3U`：连续 URL 归到同一频道的多线路、按 `group-title` 分组（央视/卫视/港澳台/影视轮播/体育）、容错上游字节截断造成的畸形组名。实测 187 频道/389 线路/5 组，同名频道合并恢复正常，左下角切线和超时自动换线恢复生效。

### v1.9.3
- **支持影视仓多级索引订阅**：导入 `zheteng.json` 等主索引不再报「配置中没有 sites」。影视仓配置是三级结构（`storeHouse` 多仓 → `urls` 多线路 → 末级 `api.json` 含 sites），原壳只认顶层 sites。新增 `expandSubscription()` 逐级展开：多仓取首个可达仓库、多线路并发测速选最快可用线路（避免合并 500+ 站拖垮启动测速），末级直接返回。展开只在导入时做一次并持久化，启动读缓存不影响。实测三级索引 656ms 完成展开选线。

### v1.9.2
- **修复便携版外壳 exe 没图标**：真根因是 `signAndEditExecutable:false` 让 electron-builder 跳过了对自解压外壳的图标注入（`afterPack` 只改到内层程序，用户双击不到）。⚠️ **绝不能对最终 exe 直接跑 rcedit**——会丢掉尾部 NSIS payload（66MB→410KB，程序报废）。新增 `scripts/inject_icon_keep_overlay.py`：只对 PE 主体注入图标再把 overlay 原样拼回；`afterAllArtifactBuild` 钩子自动调用。验证：大小不变、7/7 图标命中、真实启动可自解压运行。

### v1.9.1
- **分类栏多行显示**：`.cat-bar` 改为 `flex-wrap` 自动换行，不再横向溢出看不到后面的标签；超过 12 个的分类收进「更多 N 个 ⌄」可展开/收起。
- **父类分类兜底聚合**：电影/连续剧/综艺/动漫/短剧等父类在苹果 CMS 里 `total=0`（内容都在子类），新增 `PARENT_GROUPS` 语义归组 + `fetchCategoryByName()`：先走原有精确匹配，查不到才展开子类并发抓取合并去重，**不破坏原机制**。「全部」在首页无缓存时也能进入完整分页列表。
- **目录版 EXE 图标**：新增 `scripts/deploy_dir.py`，把 `electron.exe` 改名 `MediaShell.exe` 并用 rcedit 注入图标；便携版 PE 资源已含 7 尺寸图标（看不到多为 Windows 图标缓存，需刷新）。

### v1.9.0
- **空壳首启架构**：应用不再内置任何影视资源；新增 `user-store.js` 把订阅与设置存 `DATA_DIR`。首次启动空壳引导、不发网络请求，导入一次后自动加载；新增 9 个用户配置 IPC（导入/导出备份/设置/重置等）。
- **播放器体验**：单击画面暂停/恢复、双击全屏，移除中央常驻播放按钮；新增全屏/小窗(PiP)/弹幕按钮与自定义控制条。
- **弹幕**：总开关 + 按源 URL 哈希独立记忆开关；主题明暗两套（持久化的 CSS 变量）；历史显示点播进度并可续播；重置弹框二次确认。
- 新增 `scripts/smoke_test.js`（10 项）与 `scripts/store_test.js`（11 项），均全绿。

### v1.8.0
- **新增应用图标**：新增 `build/icon.ico`（16/24/32/48/64/128/256 七尺寸）与 `build/icon.png`（512×512）。设计为「圆角电视屏底板 + 品牌渐变播放三角 + 直播信号弧」，配色取自界面主题（强调色 `#ff5c7a`、次强调 `#6ea8ff`、底色 `#0d0f14`）。
- 图标由 `scripts/make_icon.py` **纯标准库生成**（不依赖 PIL/图像库），可重复构建：`python scripts/make_icon.py`。
- `electron-builder.yml` 的 `win.icon` 指向 `build/icon.ico`；`main.js` 的 `BrowserWindow.icon` 指向 `icon.png`（随 asar 打包，任务栏/窗口标题栏均显示图标）。

### v1.7.0
- 直播源改为影视仓/TVBox 标准 TXT（UTF-8 BOM + CRLF、一行一条线路、同名频道合并为多线路），本地内置 `TVLives.txt` / `BiliLive.txt` / `LiveSports.txt` 全部刷新到最新版本。
- 站点配置切到永久固定地址链：`zheteng_v2.json`（主 cdn + 备 gcore）→ `aizheteng_v2.json` → `YSCv3/` → `TVLives_v2.m3u`。
- 修复：`parseTVLines` 按频道名合并同名行（此前同一频道会显示成多条重名条目），并剥离 BOM、兼容 `,` 与 `#` 两种地址分隔。


当前 **v1.12.0**（开发日志见独立仓库 [MediaShell-DevLog](https://github.com/amygoTV/MediaShell-DevLog)）。

### 单文件便携版（推荐）

发布页 `MediaShell便携版.exe`（约 66MB）——双击即用，自解压到本机临时目录运行，无需 bat 启动器、无需散落 dll。启动后如需持久化收藏/历史，可设置环境变量 `MSHELL_DATA` 指向固定目录（默认随解压目录）。

### 直播页

左侧可折叠频道分类栏（同名频道去重、多源线路合并），右侧播放器预览；画面左下角切换线路，支持超时自动换线、解码方式（硬件/软件/自动）与播放器（内置 / mpv / VLC / PotPlayer，自动检测本机安装）选择。检测到 mpv 时优先用其硬件解码，显著降低直播卡顿。

直播流经**主进程本地代理**（`127.0.0.1:19871`）转发：绝大多数 IPTV 源不返回 CORS 头，浏览器直连会被拦截，代理负责拉取 m3u8、重写分片地址并透传 TS 字节流。右上角「🔍 检测线路」可并发实测每条线路是否可播，侧栏显示 `可用/总数`，点击频道时自动优先选用已验证可用的线路。

直播页性能：频道量已达 2800+，用 Map 索引 + 事件委托 + 分组按需渲染（默认每组 60 个，可展开），实测 DOM 节点 3004 → 391、渲染 135ms → 4ms。本地源毫秒级先渲染，远程赛事源后台追加（首屏 13.3s → 0.12s）。

## 启动

### 已部署成品（D 盘）

双击 `D:\MediaShell\Start MediaShell.bat` 即可启动。程序和数据都在 D 盘：

- 程序：`D:\MediaShell\electron.exe`
- 配置：`D:\MediaShell\resources\app.asar` 内的 `config/`
- 数据（历史/收藏/播放列表）：`D:\MediaShell\userdata\`

> 启动器已自动清除 `ELECTRON_RUN_AS_NODE` / `NODE_OPTIONS` 环境变量，避免与开发工具的 Node 环境冲突。请勿直接双击 `electron.exe`，用 bat 启动。
>
> 注意：Electron 必须在**应用目录内**启动（bat 里的 `cd /d "%~dp0"` 就是为此）。若用 `electron.exe <应用路径>` 的方式传入路径参数，Electron 会忽略该参数，导致配置不加载、界面空白。

### 从源码重建

```bat
cd DesktopShell
npm install --registry https://registry.npmmirror.com
npm install electron@28.3.3 asar --save-dev --registry https://registry.npmmirror.com
build.bat
```

`build.bat` 会把源码打包为 `app.asar`，并复制到 `..\MediaShellApp\resources\app.asar`。

## 功能

| 模块 | 说明 |
|---|---|
| 采集站 | 内置 `YSCSites.json` 的 19 个站点（9 个 CMS + 10 个插件源），侧栏切换；启动时自动测速并选最快的可用站，CMS 站（http api）可用，`csp_*` 插件站会灰显并提示（桌面端无法运行影视仓 jar 插件） |
| 首页 | **电视主页风格**：顶部大图 Banner 自动轮播（热播推荐，带标题/播放按钮）、横向分类标签栏、每个分类一行横向滚动海报（鼠标悬停左右滑动）；点分类标签即切换下方横排内容，点「更多」进入完整分页网格。**多站竞速**取数（并发 3 站，先回先用）+ 骨架屏 + 5 分钟缓存，实测首屏 95ms 出 32 张海报、203ms 分类就绪（45 个） |
| 分类 | 自动解析站点真实 `type_id`（`ac=list`），按分类拉海报，支持分页；首页横排「更多」与分类标签联动 |
| 搜索 | 顶部搜索框回车，在当前 CMS 站按 `wd=` 搜索 |
| 详情 | 海报、简介、主演、多播放源、选集；鼠标悬停海报即后台预取详情，点击秒开（实测 1.1s） |
| 播放 | 内嵌 `video` + hls.js 播放 m3u8/mp4；支持「系统播放器」用 PotPlayer/VLC 打开 |
| 直播 | 读取 `TVLives.txt` / `BiliLive.txt`（由 GitHub Actions 每天重建并验证，央视 CCTV1-17 + 31 省卫视 + 深圳卫视保底）及赛事 M3U，按分组展示频道；同名频道合并多线路，经主进程流媒体代理播放 |
| 自动选站 | 侧栏「⚡ 自动选站」并发测速全部 CMS 站，一键切到最快可用站 |
| 收藏/历史 | 本地保存（localStorage，位于 D 盘 userdata） |
| 导入订阅 | 侧栏「导入订阅」可填任意影视仓 JSON 地址覆盖当前站点配置 |
| 重载配置 | 侧栏「重载配置」重新读取内置配置 |

## 直播源自动重建

`scripts/build_live_sources.py` 是直播源的统一筛选流水线，每 6 小时由 `.github/workflows/LiveSources.yml` 自动执行：

1. 拉取多个上游 m3u（实测可播率：huyayqk 94% / douyuyqk 95% / yylunbo 95% / IPTV-V4 85% / CNTV-V4 82% / bililive 15%）
2. 规则过滤广告台（频道名特征 + 广告/图床域名 + 静态录像后缀）
3. **逐条实测可播性**（并发探测，只保留真正返回 m3u8 的线路）
4. 修正错台（一条流被标成多个台名 → 只保留一个；同名不同 URL → 合并为多线路）
5. 名称归一 + 同名合并，输出 `TVLives.txt` / `BiliLive.txt`

跑完会自动校验格式与广告残留，不通过则不提交。上游缺失的频道（如 CCTV6）由脚本内置的「保底线路」补齐。

手动执行：

```bash
python3 scripts/build_live_sources.py                    # 全量
python3 scripts/build_live_sources.py --probe-limit 60    # 快速通道
```

## 技术说明

- **跨域**：渲染进程不能直接请求 CMS 接口，所有网络请求走主进程 `http-get` IPC 代理，支持重定向与 GBK 解码。
- **安全防护**：实测部分采集站域名过期后被拍卖，会 302 跳转到博彩类域名。主进程 HTTP 与流媒体代理均对重定向目标做黑名单校验，命中即拒绝跟随；这类被劫持的站点已从配置移除。
- **超时语义**：主进程 `http-get` 的 `timeout` 为**总预算**（含自动重试），渲染层全部超时收敛在 5~9 秒，避免「以为 8s 实际等 15s」。
- **自动自检**：`electron.exe --selftest`（或 `MSHELL_SELFTEST=1`）会输出 `userdata/selftest.json`（首页取数耗时、直播目录、代理抽样）与 `selftest-ui.json`（首屏海报数/分类数），便于回归验证。
- **数据源**：所有请求直连采集站/CMS，壳本身不托管任何影视内容，仅提供浏览与播放界面。
- **不写 C 盘**：Electron `userData` 通过 `app.setPath` 指向应用目录下的 `userdata/`，历史收藏、播放列表、会话数据全部落在 D 盘。
- **兼容性**：仅支持苹果 CMS `provide/vod` 接口（type=1 的 http 站）；影视仓专用 Spider 插件站（`csp_*`，需 jar）在桌面端不可用，需使用安卓影视仓。
- **HLS**：hls.js 随包内置（`vendor/hls.min.js`），无需联网加载播放器。

## 目录结构

```
MediaShell/
  main.js          Electron 主进程：窗口、配置读取、HTTP 代理、外部播放器、数据目录
  preload.js       contextBridge 安全暴露 IPC
  index.html       页面结构
  overlay.html     直播画面右下角浮层（全屏/小窗/跳过设置）
  style.css        深色大屏样式
  app.js           渲染逻辑：站点/分类/海报墙/搜索/详情/直播/播放
  config/          内置配置（YSCSites.json、直播 txt、channel_plan.json 等）
  vendor/          ArtPlayer 5.4.0 / hls.js 1.7.4 / mpegts.js 1.8.2
  seed/            首启播种到 userdata 的默认订阅与设置
  players/         便携版内置 mpv 存放位置（大文件不入库，见目录内说明）
  scripts/         smoke_test.js + 各版本专项单测 + 打包/图标脚本
  tools/           真实 Electron / CDP 端到端验证与排障工具
  build.bat         打包脚本
  .gitignore
```

## 构建

Electron 28.3.3 + electron-builder 24.13.3，无需 npm 依赖即可运行（前端库已放 `vendor/`）。打包前需准备 `node_modules/electron/dist`（Electron 运行时）与 nsis 缓存；`players/` 内自备 `mpv.exe` 与 `d3dcompiler_43.dll` 才能产出「换机即用」的真便携版（共约 126MB，体积原因不入库）。

- 目录版部署：只替换 `resources/app.asar`。
- 便携版部署：代码内嵌在 exe 里，**必须重新打包**；每次换新 output 目录，复用会 `EBUSY` 或混入旧产物。

## 许可

MIT。影视资源来自公开采集站，请遵守当地法律法规，仅作个人学习研究使用。
