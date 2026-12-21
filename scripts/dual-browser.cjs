const { chromium } = require('../.checks/node_modules/playwright-core'),
  assert = require('assert/strict');
const port = 31847,
  url = 'http://127.0.0.1:' + port;
const proc = require('child_process').spawn(process.execPath, ['dist/server.mjs'], {
  windowsHide: true,
  stdio: 'inherit',
  env: {
    ...process.env,
    PORT: port,
    HOST: '127.0.0.1',
    DATA_DIR: '.checks/db-' + process.pid,
    DEEPSEEK_API_KEY: '',
    GEMINI_API_KEY: '',
    NODE_ENV: 'production',
  },
});
let browser;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn) => {
  for (let i = 0; i < 120; i++) {
    if (await fn()) return;
    await wait(100);
  }
  throw Error('timeout ' + fn);
};
const states = [],
  pages = [];
async function main() {
  await until(async () =>
    fetch(url + '/api/health')
      .then((r) => r.ok)
      .catch(() => false),
  );
  browser = await chromium.launch({
    channel: process.env.TEST_BROWSER || 'msedge',
    headless: true,
    args: ['--enable-unsafe-swiftshader'],
  });
  for (const [i, width] of [1440, 390].entries()) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    pages.push(page);
    page.setDefaultTimeout(9000);
    page.on('pageerror', (e) => console.error('PAGE', e.message));
    page.on('dialog', (d) => d.accept());
    page.on('websocket', (ws) =>
      ws.on('framereceived', ({ payload }) => {
        let m = JSON.parse(payload);
        if (m.type === 'table_state') states[i] = m.state;
        if (m.type === 'error') console.error(m);
      }),
    );
    await page.goto(url + (i ? '/?room=' + states[0].roomId : ''), { waitUntil: 'domcontentloaded' });
    if (!i) {
      await page.getByText('创建牌桌', { exact: true }).first().click();
      await page.getByText('确认创建牌桌', { exact: true }).click();
    }
    await page.getByPlaceholder('输入牌手昵称').fill(i ? '测试乙' : '测试甲');
    await page.getByText('确认入座', { exact: true }).click();
    await until(() => states[i]?.players.length === i + 1);
  }
  await concurrent();
  console.log('joined', states[0].roomId);
  const [a, b] = pages;
  for (let n = 1; n <= 3; n++) {
    if (n > 1) await a.getByText(n === 2 ? '切换短牌' : '切换长牌', { exact: true }).click();
    await until(() => states.every((s) => s.rulesRevision === n - 1));
    for (const page of pages) {
      await page.getByRole('button', { name: '查看牌型大小' }).click();
      const dialog = page.getByRole('dialog', { name: n === 2 ? '短牌 · 牌型大小' : '经典长牌 · 牌型大小' });
      const names = await dialog.locator('div.text-sm.font-semibold').allTextContents();
      assert.deepEqual(names.slice(3, 5), n === 2 ? ['同花', '葫芦'] : ['葫芦', '同花']);
      await dialog.getByLabel('关闭牌型说明').click();
    }
    await a.getByTestId('start-hand-btn').click();
    await until(() => states.every((s) => s.handNumber === n));
    const t = states[0];
    assert.equal(t.dealerSeatIndex, (n - 1) % 2);
    assert.equal(t.pot, 30);
    assert.equal(t.ruleSetId, n === 2 ? 'shortdeck-v1' : 'standard-v1');
    assert.equal(t.bigBlind, n === 2 ? 10 : 20);
    console.log(n, t.ruleSetId, t.dealerSeatIndex, t.pot);
    for (let j = 0; j < 15; j++) {
      if (states.every((s) => s.phase === 'showdown')) break;
      const idx = states.findIndex((s) => s.myAvailableActions);
      if (idx < 0) {
        await wait(200);
        continue;
      }
      const p = pages[idx],
        old = states[idx];
      const btn = p
        .getByTestId('action-dock')
        .getByRole('button', { name: j === 0 ? /加注至/ : /跟注|让牌/ })
        .first();
      await btn.click();
      await until(() =>
        states.every((s) => s.currentTurnPlayerId !== old.currentTurnPlayerId || s.phase !== old.phase),
      );
    }
    assert.equal(states[0].phase, 'showdown');
    const cards = states[0].players.flatMap((p) => p.holeCards).concat(states[0].communityCards);
    assert.equal(new Set(cards.map((c) => c.suit + c.rank)).size, 9);
    if (n === 2) assert.ok(cards.every((c) => c.rank >= 6));
    assert.deepEqual(states[0].winners, states[1].winners);
    assert.equal(
      states[0].players.reduce((s, p) => s + p.chips, 0),
      4000,
    );
    if (n === 1) await a.getByText(/自动开局.*开$/).click();
    if (n === 2) {
      states[1] = null;
      await b.goto(url + '/?room=' + t.roomId, { waitUntil: 'domcontentloaded' });
      await b.getByText('确认入座', { exact: true }).click();
      await until(() => states[1]?.handNumber === 2);
    }
  }
  await a.getByLabel('打开本场复盘').click();
  await a
    .getByText(/短牌 · 前注/)
    .last()
    .click();
  await a.getByText(/对手范围依据/).first().click();
  await a.getByText(/按当时牌面、动作与下注尺度/).first().waitFor();
  await a.getByText(/随机对手 → 行动范围/).first().waitFor();
  await a
    .getByText(/短牌参考矩阵/)
    .first()
    .click();
  await until(async () => (await a.locator('[data-testid^=matrix-cell-]').count()) === 81);
  assert.ok(await a.locator('canvas').count());
  assert.equal(await b.getByLabel('移动端 2D 牌桌').count(), 1);
  const priorities = a.getByRole('region', { name: '优先复习' });
  await priorities.getByText('优先复习 · 短牌').waitFor();
  const firstIssue = priorities.getByRole('button', { name: /查看该步/ }).first();
  if (await firstIssue.count()) {
    const [, hand, step] = (await firstIssue.innerText()).match(/第 (\d+) 局[^#]+#(\d+)/);
    await firstIssue.click();
    await a.locator('#review-focus-' + hand + '-' + step + ':focus').waitFor();
    console.log('verified review jump', hand, step);
  } else {
    await priorities.getByText(/暂未发现|暂无可评估/).waitFor();
  }
  await verifyStartingChips();
  console.log(
    'verified 81 cells',
    await a.locator('canvas').count(),
    await b.getByLabel('移动端 2D 牌桌').count(),
  );
}
async function verifyStartingChips() {
  const page = await browser.newPage();
  page.setDefaultTimeout(9000);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.getByText('创建牌桌', { exact: true }).first().click();
  await page.getByText('短牌 · 36 张', { exact: true }).click();
  assert.equal(await page.getByLabel('全员前注').inputValue(), '5');
  assert.equal(await page.getByLabel('按钮盲', { exact: true }).inputValue(), '5');
  const chips = page.getByLabel('自定义初始筹码');
  assert.equal(await chips.inputValue(), '1000');
  assert.equal(await chips.getAttribute('min'), '50');
  for (const value of [49, 50, 1000, 1001, 1000.5, 200000, 200001]) {
    await chips.fill(String(value));
    assert.equal(await chips.evaluate(el => el.checkValidity()),
      Number.isInteger(value) && value >= 50 && value <= 200000, String(value));
  }
  await page.getByRole('button', { name: /^1,?000$/ }).click();
  assert.equal(await chips.inputValue(), '1000');
  for (const label of ['确认创建牌桌', '短牌 · 前注 5 / 按钮盲 5']) {
    const response = page.waitForResponse(r => r.url().endsWith('/api/rooms') && r.request().method() === 'POST');
    await page.getByText(label, { exact: true }).first().click();
    const result = await response;
    verifyShortDefaults(result.request().postDataJSON());
    verifyShortDefaults((await result.json()).room);
    await page.getByPlaceholder('输入牌手昵称').waitFor();
    console.log('verified short deck defaults', label);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
  }
  await page.close();
}
function verifyShortDefaults(room) {
  const expected = { ruleSetId: 'shortdeck-v1', smallBlind: 5, bigBlind: 5, startingChips: 1000,
    turnTimeoutSec: 0, allowRebuy: true, botAutoReveal: true };
  for (const [key, value] of Object.entries(expected)) assert.equal(room[key], value, key);
}
main()
  .catch(async (e) => {
    console.error(e);
    for (const p of pages) console.log((await p.locator('body').innerText()).slice(-550));
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    proc.kill();
  });

async function concurrent() {
  const create = async (payload) =>
    fetch(url + '/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  const ruleSetId = 'shortdeck-v1';
  verifyShortDefaults((await (await create({ ruleSetId })).json()).room);
  assert.equal((await create({ ruleSetId, smallBlind: -1 })).status, 400);
  const { room } = await (await create({ ruleSetId, smallBlind: 7, bigBlind: 11 })).json();
  assert.equal(room.ruleSetId, ruleSetId);
  const clients = [];
  try {
    for (const playerId of ['guest1', 'guest2']) {
      const ws = new WebSocket(url.replace('http', 'ws') + '/ws');
      const client = { ws, send: (m) => ws.send(JSON.stringify(m)), errors: [] };
      clients.push(client);
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.type === 'table_state') client.state = m.state;
        if (m.type === 'error') client.errors.push(m.message);
      };
      await until(() => ws.readyState === 1);
      client.send({
        type: 'join_room',
        roomId: room.roomId,
        playerId,
        playerName: playerId,
        seatSecret: 'browser-test-' + playerId,
      });
      await until(() => client.state);
    }
    const [host, guest] = clients;
    const req = { type: 'switch_rules', ruleSetId: 'standard-v1', rulesRevision: 0 };
    guest.send(req);
    await until(() => guest.errors.length === 1);
    host.send({ ...req, rulesRevision: 4 });
    await until(() => host.errors.length === 1);
    host.send({ type: 'start_hand', rulesRevision: 0 });
    await until(() => guest.state.phase === 'preflop');
    host.send(req);
    await until(() => host.errors.length === 2);
    assert.equal(host.state.pot, 25);
    assert.equal(states[0].ruleSetId, 'standard-v1');
    assert.equal(states[0].phase, 'waiting');
    guest.send({ type: 'player_action', rulesRevision: 0, action: { type: 'fold' } });
    await until(() => host.state.nextHandAt);
    host.send(req);
    await until(() => host.errors.length === 3);
    host.send({ type: 'toggle_auto_next', enabled: false, rulesRevision: 0 });
    await until(() => !host.state.nextHandAt);
    host.send(req);
    host.send(req);
    await until(() => guest.state.rulesRevision === 1);
    host.send({ type: 'start_hand', rulesRevision: 0 });
    await until(() => host.errors.length === 4);
    assert.equal(host.state.handNumber, 1);
    assert.equal(host.state.ruleSetId, 'standard-v1');
    console.log('concurrent room and rejected requests', guest.errors, host.errors);
  } finally {
    clients.forEach((c) => c.ws.close());
  }
}
