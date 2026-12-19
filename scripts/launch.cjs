const { spawn, spawnSync } = require('node:child_process');
const { setTimeout: wait } = require('node:timers/promises');

const host = '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const url = `http://${host}:${port}/`;

async function ready() {
  try {
    const response = await fetch(url + 'api/health', {
      signal: AbortSignal.timeout(1500),
      redirect: 'error',
    });
    if (!response.ok) return false;
    const data = await response.json();
    return data.ok && data.botEngine && typeof data.gtoSolverCacheSize === 'number';
  } catch {
    return false;
  }
}

function openGame() {
  console.log('游戏地址', url);
  if (process.env.BROWSER === 'none') return;
  const result = spawnSync('cmd.exe', ['/d', '/c', 'start', url], { windowsHide: true });
  if (result.status !== 0) console.warn('浏览器未能自动打开，请手动访问上方地址。');
}

async function main() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 5)) throw Error('请升级到 Node.js 24。');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('PORT 端口设置无效。');
  if (await ready()) {
    console.log('游戏已在运行，正在打开已有牌桌大厅。');
    return openGame();
  }

  console.log('正在启动游戏，请保留此窗口。按 Ctrl+C 停止服务器。');
  const portable = !require('node:fs').existsSync('server.ts');
  const args = portable ? ['dist/server.mjs'] : ['--import', 'tsx', 'server.ts'];
  const server = spawn(process.execPath, args, {
    stdio: 'inherit',
    env: { ...process.env, HOST: host, PORT: String(port), NODE_ENV: portable ? 'production' : 'development' },
  });
  server.on('exit', code => {
    process.exitCode = code ?? 1;
    if (code) console.error(`服务器已退出。若提示 EADDRINUSE，请检查端口 ${port} 是否被占用。`);
  });
  const deadline = Date.now() + 60000;
  while (server.exitCode === null && !server.signalCode) {
    if (await ready()) return openGame();
    if (Date.now() >= deadline) {
      console.error('服务器在 60 秒内未就绪，请检查上方日志。');
      server.kill();
      process.exitCode = 1;
      return;
    }
    await wait(350);
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
