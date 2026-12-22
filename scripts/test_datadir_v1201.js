// v1.20.1：数据目录解析单元测试（模拟四种启动形态）
// 复刻 main.js resolveDataDir() 的逻辑，验证便携版不再落到 %TEMP%
const path = require('path');
const fs = require('fs');
const os = require('os');

function resolveDataDir({ env, execPath, isPackaged, appDir, exists }) {
  if (env.MSHELL_DATA) return env.MSHELL_DATA;
  if (!isPackaged) return path.join(appDir, '..', '..', 'userdata');
  const portableFile = env.PORTABLE_EXECUTABLE_FILE || '';
  const portableDir = env.PORTABLE_EXECUTABLE_DIR || '';
  const exeDir = portableFile ? path.dirname(portableFile) : (portableDir || path.dirname(execPath));
  const sibling = path.join(exeDir, 'userdata');
  if (exists(sibling)) return sibling;
  const shared = 'D:\\MediaShell\\userdata';
  if (exists(shared)) return shared;
  return sibling;
}

const REAL = fs.existsSync;
let pass = 0, fail = 0;
function check(name, got, expect) {
  const ok = got === expect;
  ok ? pass++ : fail++;
  console.log((ok ? '  PASS  ' : '  FAIL  ') + name);
  console.log('         实际=' + got);
  if (!ok) console.log('         期望=' + expect);
}

// ① 便携版（用户双击 dist 里的 exe）：exe 同级无 userdata → 落到 D 盘共享目录
check('① 便携版 → D:/MediaShell/userdata',
  resolveDataDir({
    env: {
      PORTABLE_EXECUTABLE_FILE: 'G:\\x\\dist-exe-v1200b\\MediaShell-1.20.1-portable.exe',
      PORTABLE_EXECUTABLE_DIR: 'G:\\x\\dist-exe-v1200b',
    },
    execPath: 'D:\\User\\Temp\\MediaShellData\\MediaShell.exe',
    isPackaged: true, appDir: 'D:\\User\\Temp\\MediaShellData\\resources\\app',
    exists: (p) => p === 'D:\\MediaShell\\userdata' ? REAL(p) : false,
  }),
  'D:\\MediaShell\\userdata');

// ② 便携版在 D 盘：exe 同级有 userdata → 用同级（目录版与便携版同处一地，共用）
check('② 便携版放 D 盘 → D:/MediaShell/userdata',
  resolveDataDir({
    env: {
      PORTABLE_EXECUTABLE_FILE: 'D:\\MediaShell\\MediaShell-1.20.1-portable.exe',
      PORTABLE_EXECUTABLE_DIR: 'D:\\MediaShell',
    },
    execPath: 'D:\\User\\Temp\\MediaShellData\\MediaShell.exe',
    isPackaged: true, appDir: 'D:\\User\\Temp\\MediaShellData\\resources\\app',
    exists: REAL,
  }),
  'D:\\MediaShell\\userdata');

// ③ 目录版：exe 同级 userdata
check('③ 目录版 → D:/MediaShell/userdata',
  resolveDataDir({
    env: {},
    execPath: 'D:\\MediaShell\\MediaShell.exe',
    isPackaged: true, appDir: 'D:\\MediaShell\\resources\\app',
    exists: REAL,
  }),
  'D:\\MediaShell\\userdata');

// ④ Start.bat 显式 MSHELL_DATA 最高优先
check('④ MSHELL_DATA 最高优先',
  resolveDataDir({
    env: { MSHELL_DATA: 'D:\\MediaShell\\userdata' },
    execPath: 'D:\\MediaShell\\MediaShell.exe',
    isPackaged: true, appDir: 'D:\\MediaShell\\resources\\app',
    exists: REAL,
  }),
  'D:\\MediaShell\\userdata');

// ⑤ 关键回归：便携版绝不能落到 %TEMP%
const tmpResult = resolveDataDir({
  env: {
    PORTABLE_EXECUTABLE_FILE: 'G:\\x\\dist\\MediaShell-portable.exe',
    PORTABLE_EXECUTABLE_DIR: 'G:\\x\\dist',
  },
  execPath: 'D:\\User\\Temp\\MediaShellData\\MediaShell.exe',
  isPackaged: true, appDir: 'D:\\User\\Temp\\MediaShellData\\resources\\app',
  exists: (p) => p === 'D:\\MediaShell\\userdata',
});
const notTmp = !/\\Temp\\|MediaShellData/i.test(tmpResult);
notTmp ? pass++ : fail++;
console.log((notTmp ? '  PASS  ' : '  FAIL  ') + '⑤ 便携版不落 %TEMP%');
console.log('         实际=' + tmpResult);

// ⑥ 开发模式
check('⑥ 开发模式 → 项目外层 userdata',
  resolveDataDir({
    env: {},
    execPath: 'G:\\x\\MediaShellRepo\\node_modules\\electron\\dist\\electron.exe',
    isPackaged: false, appDir: 'G:\\x\\MediaShellRepo',
    exists: REAL,
  }),
  path.join('G:\\x\\MediaShellRepo', '..', '..', 'userdata'));

console.log('\n' + pass + '/' + (pass + fail) + ' 通过');
process.exit(fail === 0 ? 0 : 1);
