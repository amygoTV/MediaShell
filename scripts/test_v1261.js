// v1.26.1 专项：退出后孤儿 mpv 防护
// 场景：退出时杀 mpv → 渲染层 end-file 自动换源 → 主进程又拉起新 mpv → 孤儿后台出声
// 验证：appQuitting 守卫 + 同步 taskkill + will-quit 兜底 + 渲染层 quitting 静默
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('  ok - ' + name); }
  else { fail++; console.log('  FAIL - ' + name); }
}

const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

ok('版本号 1.26.1', pkg.version === '1.26.1');
ok('main.js 引入 spawnSync', /\bconst\s*\{\s*spawn,\s*spawnSync\s*\}\s*=\s*require\('child_process'\)/.test(main));
ok('appQuitting 标记声明', /let appQuitting = false;/.test(main));
ok('before-quit 首行立标记', /app\.on\('before-quit'[^]*?appQuitting = true;/.test(main));
ok('before-quit 同步杀外部播放器', /app\.on\('before-quit'[^]*?killExternalPlayer\(true\)/.test(main));
ok('before-quit 同步 closeEmbed', /app\.on\('before-quit'[^]*?closeEmbed\(true\)/.test(main));
ok('will-quit 兜底清扫存在', /app\.on\('will-quit'[^]*?killExternalPlayer\(true\)[^]*?closeEmbed\(true\)/.test(main));
ok('killExternalPlayer 支持同步模式', /function killExternalPlayer\(sync\)[^]*?if \(sync\) spawnSync\('taskkill'/.test(main));
ok('closeEmbed 支持同步模式', /function closeEmbed\(sync\)[^]*?if \(sync\) spawnSync\('taskkill'/.test(main));
ok('live-embed 退出守卫', /ipcMain\.handle\('live-embed'[^]*?if \(appQuitting\) return \{ error: 'quitting' \};/.test(main));
ok('play-external 退出守卫', /ipcMain\.handle\('play-external'[^]*?if \(appQuitting\) return \{ error: 'quitting' \};/.test(main));
ok('渲染层 quitting 静默不换线', /r\.error === 'quitting'\) return;/.test(app));
ok('渲染层守卫位于自动换线之前', app.indexOf("r.error === 'quitting'") < app.indexOf('内嵌启动失败先自动换线'));
ok('普通路径仍为异步 taskkill（不阻塞换线）', main.includes("spawn('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore' })"));

console.log('\nv1.26.1: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
