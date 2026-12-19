import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const manifest = JSON.parse(fs.readFileSync('package.json', 'utf8'));
assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
const name = `newHoldem-v${manifest.version}-portable`;
const out = path.resolve('releases');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'newHoldem-release-'));
const root = path.join(temp, name);
const windows = process.platform === 'win32';
const run = (cmd, args, cwd = process.cwd()) =>
  execFileSync(cmd, args, { cwd, windowsHide: true, encoding: 'utf8' });

// Copy only the installed production dependency graph. Nested node_modules
// directories are handled individually so dev tools cannot leak into the bundle.
function copy(source, target) {
  const stat = fs.lstatSync(source);
  if (stat.isDirectory()) {
    fs.mkdirSync(target, { recursive: true });
    for (const entry of fs.readdirSync(source)) {
      if (['node_modules', '.git', '.cache'].includes(entry)) continue;
      copy(path.join(source, entry), path.join(target, entry));
    }
    return;
  }
  assert(stat.isFile(), 'Unexpected link or special file: ' + source);
  assert(!/\.(node|exe|dll|dylib|so|sqlite|pem|key)$|^\.env($|\.)|^\.npmrc$/i.test(path.basename(source)), source);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
}

function stage() {
  for (const entry of ['dist', 'LICENSE', 'DISCLAIMER.md', 'scripts/launch.cjs']) {
    copy(entry, path.join(root, entry));
  }
  const paths = run(process.execPath, [process.env.npm_execpath, 'ls', '--omit=dev', '--all', '--parseable']);
  const packages = paths.trim().split(/\r?\n/).map(p => path.relative(process.cwd(), p)).filter(Boolean);
  for (const entry of packages) {
    assert(entry.startsWith('node_modules' + path.sep), entry);
    const pkg = JSON.parse(fs.readFileSync(path.join(entry, 'package.json'), 'utf8'));
    assert(!pkg.os && !pkg.cpu, 'Platform-specific dependency: ' + entry);
    copy(entry, path.join(root, entry));
  }
  console.log('运行依赖数量', packages.length);
  const batch = [
    '@echo off', 'setlocal', 'chcp 65001 >nul', 'title newHoldem',
    'pushd "%~dp0" || exit /b 1',
    'where node.exe >nul 2>&1 || (echo 请先安装 Node.js 24。 & pause & exit /b 1)',
    'node scripts\\launch.cjs', 'if errorlevel 1 pause', 'popd', ''
  ].join('\r\n');
  fs.writeFileSync(path.join(root, 'start-windows.bat'), batch);
  fs.writeFileSync(path.join(root, 'start.sh'), `#!/bin/sh
set -eu
cd "$(dirname "$0")"
export NODE_ENV=production HOST=127.0.0.1
echo "Open http://127.0.0.1:\${PORT:-3000}/ in your browser"
exec node dist/server.mjs
`, { mode: 0o755 });
  fs.writeFileSync(path.join(root, 'README.txt'), `newHoldem v${manifest.version} · 经典长牌与短牌

请先安装 Node.js 24（https://nodejs.org/），将整个压缩包解压到可写目录。
Windows 双击 start-windows.bat，等待浏览器打开。请保留服务器窗口。
macOS / Linux 在解压目录运行 chmod +x start.sh && ./start.sh，再打开下方地址。
游戏地址 http://127.0.0.1:3000/，按 Ctrl+C 停止。
默认仅本机访问。首次启动会创建 data 目录，升级时请先停服备份。
无需 npm install、编译或模型密钥。短牌策略为估算。
基于 https://github.com/jianghao-jianghao-jianghao/newHoldem
请遵守随附 LICENSE 和 DISCLAIMER.md，仅限非商业用途。
`);
}

async function verify(archive, index) {
  const dir = path.join(temp, 'check-' + index);
  fs.mkdirSync(dir);
  if (!windows && archive.endsWith('.zip')) run('unzip', ['-q', archive], dir);
  else run('tar', ['-xf', archive], dir);
  const cwd = path.join(dir, name);
  const socket = net.createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const url = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, ['dist/server.mjs'], {
    cwd, stdio: 'inherit', windowsHide: true,
    env: { ...process.env, NODE_PATH: '', NODE_ENV: 'production', PORT: String(port),
      HOST: '127.0.0.1', DATA_DIR: path.join(cwd, 'data'), DEEPSEEK_API_KEY: '', GEMINI_API_KEY: '' }
  });
  const closed = once(child, 'close');
  try {
    for (let i = 0; i < 100; i++) {
      assert.equal(child.exitCode, null, 'Server exited during startup');
      const health = await fetch(url + '/api/health').catch(() => null);
      if (health?.ok && (await health.json()).ok) break;
      if (i === 99) throw Error('Startup timed out');
      await wait(150);
    }
    const page = await fetch(url);
    assert.equal(page.status, 200);
    const html = await page.text();
    for (const ext of ['js', 'css']) {
      const asset = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].find(m => m[1].endsWith('.' + ext));
      assert(asset, ext);
      const response = await fetch(url + asset[1]);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), ext === 'js' ? /javascript/ : /css/);
      await response.arrayBuffer();
    }
    for (const ruleSetId of ['standard-v1', 'shortdeck-v1']) {
      const res = await fetch(url + '/api/rooms', {method: 'POST',
        headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ruleSetId})});
      assert.equal(res.status, 201);
      assert.equal((await res.json()).room.ruleSetId, ruleSetId);
    }
    console.log('解压后健康检查、页面、静态资源和双模式建桌均通过', path.basename(archive));
  } finally {
    child.kill();
    await closed;
  }
}

try {
  stage();
  const files = [name + '.zip', name + '.tar.gz'];
  if (windows) run('tar', ['-a', '-cf', files[0], name], temp);
  else run('zip', ['-qr', files[0], name], temp);
  run('tar', ['-czf', files[1], name], temp);
  for (const [i, file] of files.entries()) await verify(path.join(temp, file), i);
  fs.mkdirSync(out, { recursive: true });
  const sums = files.map(file => {
    const source = path.join(temp, file);
    fs.copyFileSync(source, path.join(out, file));
    return createHash('sha256').update(fs.readFileSync(source)).digest('hex') + '  ' + file;
  });
  fs.writeFileSync(path.join(out, name + '-SHA256SUMS.txt'), sums.join('\n') + '\n');
  console.log(out, sums);
} finally {
  if (path.dirname(temp) === path.resolve(os.tmpdir()) && path.basename(temp).startsWith('newHoldem-release-')) {
    fs.rmSync(temp, { recursive: true, maxRetries: 3 });
  }
}
