import test from 'node:test';
import assert from 'node:assert/strict';
import { ShortRanges } from '../../server/shortRanges';
import { shortRiverAction } from './shortRiver';
import { createDeck } from './pokerEngine';
import { evaluateBestHand } from './handEvaluator';
import { encodeCardInt, evaluateCardsFast } from '../../server/gtoRanges';
import type { Card } from './types';

let seed = 37;
const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (const id of ['standard-v1', 'shortdeck-v1'] as const) {
  const short = id === 'shortdeck-v1';
  test(id + ' exhaustive and differential', () => {
    const deck = createDeck(rng, id),
      n = deck.length;
    assert.equal(new Set(deck.map(encodeCardInt)).size, short ? 36 : 52);
    const totals = Array(9).fill(0);
    const check = (cards: Card[]) => {
      const e = evaluateBestHand(cards, id);
      const fast = evaluateCardsFast(cards.map(encodeCardInt), cards.length, id);
      let value = e.score,
        packed = 0;
      for (let i = 0; i <= 5; i++) {
        packed += (value % 15) * 16 ** i;
        value = Math.floor(value / 15);
      }
      assert.equal(fast, packed);
      return Math.min(8, e.category);
    };
    for (let a = 4; a < n; a++)
      for (let b = 3; b < a; b++)
        for (let c = 2; c < b; c++)
          for (let d = 1; d < c; d++)
            for (let e = 0; e < d; e++) totals[check([deck[a], deck[b], deck[c], deck[d], deck[e]])]++;
    assert.deepEqual(
      totals,
      short
        ? [122400, 193536, 36288, 16128, 6120, 480, 1728, 288, 24]
        : [1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40],
    );
    for (let i = 0; i < 2000; i++) check(createDeck(rng, id).slice(0, 6 + (i % 2)));
  });
  test(id + ' winner', () => {
    const score = (s: string) =>
      evaluateBestHand(
        s.split(' ').map(
          (t) =>
            ({
              rank: '23456789TJQKA'.indexOf(t[0]) + 2,
              suit: ({ s: 'spades', h: 'hearts', c: 'clubs', d: 'diamonds' } as any)[t[1]],
            }) as Card,
        ),
        id,
      ).score;
    assert.equal(score('6s 7s 9s 9h Kd As Qs') > score('6s 7s 9s 9h Kd Kc Kh'), short);
    assert.equal(Math.floor(score('As 6s 7d 8h 9d') / 15 ** 5), short ? 4 : 0);
    if (short) assert.throws(() => score('As 2s 3d 4h 5d'));
  });
}

import {
  createTableState,
  addPlayerToTable,
  startNewHand,
  applyPlayerAction,
  getAvailableActions,
  switchRules,
  sanitizeTableForPlayer,
} from './pokerEngine';
function table(n: number) {
  const t = createTableState('test');
  for (let i = 0; i < n; i++) assert.ok(addPlayerToTable(t, { id: String(i), name: String(i) }).ok);
  t.hostId = '0';
  return t;
}
test('switch, rotate and live blind', () => {
  const t = table(4);
  assert.ok(switchRules(t, '1', 'shortdeck-v1', 0));
  assert.ok(!switchRules(t, '0', 'shortdeck-v1', 0));
  assert.equal(t.rulesRevision, 1);
  assert.ok(startNewHand(t, rng).ok);
  assert.equal(t.pot, 50);
  assert.ok(!startNewHand(t, rng).ok);
  assert.ok(switchRules(t, '0', 'standard-v1', 1));
  assert.equal(t.currentTurnPlayerId, '1');
  for (let i = 1; i < 4; i++) {
    const a = getAvailableActions(t, String(i))!;
    assert.equal(a.callAmount, 10);
    assert.equal(a.minRaiseTo, 20);
    assert.ok(applyPlayerAction(t, String(i), { type: 'call' }).ok);
  }
  assert.equal(t.pot, 80);
  assert.ok(applyPlayerAction(t, '0', { type: 'check' }).ok);
  assert.equal(t.currentTurnPlayerId, '1');
  while (t.currentTurnPlayerId)
    assert.ok(applyPlayerAction(t, t.currentTurnPlayerId, { type: 'check' }).ok);
  assert.equal(
    t.players.reduce((s, p) => s + p.chips, 0),
    8000,
  );
  assert.ok(!switchRules(t, '0', 'standard-v1', 1));
  assert.equal(t.bigBlind, 20);
  assert.equal(t.handHistory[0].ruleSetId, 'shortdeck-v1');
  assert.ok(startNewHand(t, rng).ok);
  assert.equal(t.dealerSeatIndex, 1);
  assert.ok(switchRules(table(15), '0', 'shortdeck-v1', 0));
});

import { equityStats } from '../../server/gtoRanges';
import { draws, hitRate } from './shortStrategy';
test('exact outcomes, split equity and draw odds', () => {
  const deck = createDeck(rng, 'shortdeck-v1');
  const board = deck.filter((c) => c.suit === 'spades' && c.rank >= 10);
  const holeCards = deck.filter((c) => c.suit === 'clubs').slice(0, 2);
  const params = { board, holeCards, opponentCount: 1, ruleSetId: 'shortdeck-v1' as const, rng };
  for (const [n, total] of [
    [3, 188790],
    [4, 12180],
    [5, 406],
  ]) {
    const opt = { ...params, board: board.slice(0, n) };
    const exact = equityStats({ ...opt, exact: true });
    assert.equal(exact.samples, total);
    assert.ok(Math.abs(exact.equity - equityStats({ ...opt, iterations: 10000 }).equity) < 0.025);
  }
  const split = equityStats({ ...params, opponentCount: 2 });
  assert.equal(split.win, 0);
  assert.equal(split.tie, 1);
  assert.ok(Math.abs(split.equity - 1 / 3) < 1e-9);
  assert.ok(Math.abs(hitRate(8, 31, 2) - 0.4559) < 0.0001);
  assert.equal(draws([...board.slice(0, 4), holeCards[0]]).flush, 5);
});

import { chooseBotAction } from '../../server/botAi';
import { buildCanonical169Matrix, buildGtoSpotWorkbench } from './gtoWorkbench';
import { generateHandReview } from '../../server/handReview';
for (const ruleSetId of ['standard-v1', 'shortdeck-v1'] as const) {
  test(ruleSetId + ' matrix and bot tournaments', () => {
    const short = ruleSetId === 'shortdeck-v1';
    const cells = buildCanonical169Matrix({
      ruleSetId,
      street: 'preflop',
      heroPosition: 'BTN',
      heroCanonicalHand: null,
      facingBet: false,
      potBB: 4,
      potOddsPct: 0,
      rangeAdvantagePct: 50,
      visibleBoard: [],
    });
    assert.equal(cells.length, short ? 81 : 169);
    assert.equal(
      cells.reduce((s, c) => s + c.combos, 0),
      short ? 630 : 1326,
    );
    for (const c of cells)
      assert.equal(Math.round(Object.values(c.mix).reduce((s, v) => s + v, 0)), 100);
    for (let i = 0; i < 32; i++) {
      const t = table(i === 0 ? (short ? 14 : 22) : 2 + (i % 6));
      if (short) switchRules(t, '0', ruleSetId, 0);
      t.players[0].chips = 5 + i;
      const sum = t.players.reduce((s, p) => s + p.chips, 0);
      assert.ok(startNewHand(t, rng).ok);
      let steps = 0;
      while (t.currentTurnPlayerId) {
        assert.ok(++steps < 250);
        const id = t.currentTurnPlayerId;
        const action = chooseBotAction(t, id, rng);
        const masked = {
          ...t,
          deck: [],
          players: t.players.map((p) => (p.id === id ? p : { ...p, holeCards: [] })),
        };
        assert.deepEqual(
          chooseBotAction(t, id, () => 0.33),
          chooseBotAction(masked, id, () => 0.33),
        );
        assert.ok(applyPlayerAction(t, id, action).ok);
      }
      assert.equal(t.phase, 'showdown');
      assert.ok(t.players.every((p) => p.chips >= 0));
      assert.equal(
        t.players.reduce((s, p) => s + p.chips, 0),
        sum,
      );
      const report = generateHandReview({ record: t.handHistory[0], heroId: '1' });
      assert.equal(report?.ruleSetId, ruleSetId);
    }
  });
}

import { computeSidePots, updateTableBlindSettings } from './pokerEngine';
import { applyHandToAchievementStats } from './achievements';
test('cumulative short raises and live button', () => {
  const t = table(5);
  switchRules(t, '0', 'shortdeck-v1', 0);
  t.players[2].chips = 24;
  t.players[3].chips = 30;
  startNewHand(t, rng);
  applyPlayerAction(t, '1', { type: 'call' });
  applyPlayerAction(t, '2', { type: 'raise', amount: 14 });
  assert.ok(t.raiseLockedPlayerIds.includes('1'));
  applyPlayerAction(t, '3', { type: 'raise', amount: 20 });
  applyPlayerAction(t, '4', { type: 'call' });
  applyPlayerAction(t, '0', { type: 'call' });
  assert.equal(getAvailableActions(t, '1')?.canRaise, true);
  assert.equal(getAvailableActions(t, '1')?.minRaiseTo, 30);
  const u = table(2);
  switchRules(u, '0', 'shortdeck-v1', 0);
  u.players[0].chips = 10;
  startNewHand(u, rng);
  assert.equal(u.phase, 'showdown');
  assert.equal(u.pot, 20);
});
for (const id of ['standard-v1', 'shortdeck-v1'] as const)
  test(id + ' 90 main, 80 side and 30 refund', () => {
    const t = table(3);
    if (id === 'shortdeck-v1') switchRules(t, '0', id, 0);
    const first = id === 'shortdeck-v1' ? 1 : 0;
    for (let i = 0; i < 3; i++) t.players[(i + first) % 3].chips = [100, 70, 30][i];
    startNewHand(t, rng);
    applyPlayerAction(t, String(first), { type: 'raise', amount: 100 });
    while (t.currentTurnPlayerId)
      assert.ok(applyPlayerAction(t, t.currentTurnPlayerId, { type: 'call' }).ok);
    assert.equal(t.pot, 170);
    assert.deepEqual(
      computeSidePots(t).map((p) => p.amount),
      [90, 80],
    );
    assert.equal(t.currentPotTimeline.at(-1)?.amountAdded, -30);
    assert.equal(
      t.players.reduce((s, p) => s + p.chips, 0),
      200,
    );
  });
test('room isolation, stale revision, restoration and achievement', () => {
  const t = table(3),
    u = table(2);
  switchRules(t, '0', 'shortdeck-v1', 0);
  assert.ok(updateTableBlindSettings(t, { smallBlind: 22, bigBlind: 7 }).ok);
  assert.ok(switchRules(t, '0', 'standard-v1', 0));
  assert.equal(t.bigBlind, 7);
  switchRules(t, '0', 'standard-v1', 1);
  assert.equal(t.bigBlind, 20);
  switchRules(t, '0', 'shortdeck-v1', 2);
  startNewHand(t, rng);
  startNewHand(u, rng);
  assert.equal(t.pot, 73);
  assert.equal(u.pot, 30);
  assert.equal(t.deck.length, 30);
  assert.equal(u.deck.length, 48);
  const input = {
    won: true,
    netChips: 100,
    potWon: 120,
    wasAllIn: false,
    wonByFold: true,
    currentChips: 500,
    startingChips: 400,
    bigBlind: 10,
    holeCards: [
      { rank: 6, suit: 'spades' },
      { rank: 7, suit: 'clubs' },
    ] as Card[],
  };
  assert.ok(!applyHandToAchievementStats(undefined, [], input).unlocked.includes('short_six_seven'));
  assert.ok(
    applyHandToAchievementStats(undefined, [], {
      ...input,
      ruleSetId: 'shortdeck-v1',
    }).unlocked.includes('short_six_seven'),
  );
});

import { HoldemDatabase } from '../../server/db';
import { evaluateGtoSpot } from '../../server/gtoCoach';
import { chooseBotActionWithAiEnhancement } from '../../server/botAiAdvisor';
import { validateSpotRequest } from '../../server/gtoSolver';

test('AKs facing a raise: review, coach and matrix agree on 36/64/0', () => {
  const t = table(6);
  switchRules(t, '0', 'shortdeck-v1', 0);
  startNewHand(t, () => 0.42);
  const hero = t.players[2];
  for (const rank of [14, 13] as const) {
    const i = 14 - rank;
    const cards = [t.deck, ...t.players.map((p) => p.holeCards)];
    const source = cards.find((group) => group.some((c) => c.rank === rank && c.suit === 'hearts'))!;
    const j = source.findIndex((c) => c.rank === rank && c.suit === 'hearts');
    [hero.holeCards[i], source[j]] = [source[j], hero.holeCards[i]];
  }
  assert.ok(applyPlayerAction(t, '1', { type: 'raise', amount: 56 }).ok);
  assert.ok(applyPlayerAction(t, '2', { type: 'raise', amount: 102 }).ok);
  while (t.currentTurnPlayerId)
    assert.ok(applyPlayerAction(t, t.currentTurnPlayerId, { type: 'fold' }).ok);
  const report = generateHandReview({ record: t.handHistory[0], heroId: '2' })!;
  const decision = report.streets[0].heroDecisions[0];
  const wb = buildGtoSpotWorkbench({ report, decision });
  assert.equal(report.canonicalHand, 'AKs');
  assert.deepEqual(
    wb.actionOptions.map((o) => o.gtoFreqPct),
    [36, 64, 0],
  );
  assert.equal(decision.recommendedAction, 'call');
  assert.equal(decision.verdict, 'acceptable');
  assert.equal(wb.recommendedAction, 'call');
  assert.deepEqual(
    wb.actionOptions.filter((o) => o.isRecommended).map((o) => o.key),
    ['call'],
  );
  assert.equal(wb.actionOptions.find((o) => o.isHeroAction)?.key, 'raise');
  assert.deepEqual(wb.gtoMatrix.find((c) => c.isHeroHand)?.mix, {
    raise: 36,
    call: 64,
    check: 0,
    fold: 0,
  });
  const coach = evaluateGtoSpot({
    ruleSetId: 'shortdeck-v1',
    holeCards: hero.holeCards,
    position: 'MP',
    pot: 126,
    toCall: 56,
    opponents: 5,
    facingRaises: 1,
  });
  assert.ok(coach.ok);
  assert.equal(coach.recommendedAction, 'call');
  assert.equal(Math.round(coach.preflopMix!.call * 100), 64);
});
test('short deck cannot recommend raising against a lone all-in opponent', () => {
  const t = table(2);
  switchRules(t, '0', 'shortdeck-v1', 0);
  t.players[1].chips = 50;
  startNewHand(t, () => 0.42);
  assert.ok(applyPlayerAction(t, '1', { type: 'raise', amount: 40 }).ok);
  assert.equal(getAvailableActions(t, '0')?.canRaise, false);
  assert.ok(applyPlayerAction(t, '0', { type: 'fold' }).ok);
  const report = generateHandReview({ record: t.handHistory[0], heroId: '0' })!;
  const decision = report.streets[0].heroDecisions[0];
  const wb = buildGtoSpotWorkbench({ report, decision });
  assert.equal(decision.evidence.preflopMix!.raise, 0);
  assert.notEqual(wb.recommendedAction, 'raise');
  assert.ok(wb.gtoMatrix.every((c) => c.mix.raise === 0));
});
test('legacy, idempotent public replay and rollback', () => {
  const t = table(2);
  startNewHand(t, rng);
  applyPlayerAction(t, '0', { type: 'fold' });
  const legacy = { ...t.handHistory[0] };
  delete legacy.ruleSetId;
  delete legacy.rulesRevision;
  assert.equal(generateHandReview({ record: legacy, heroId: '0' })?.ruleSetId, 'standard-v1');
  const db = new HoldemDatabase({ dbPath: ':memory:' });
  try {
    for (let i = 0; i < 2; i++) db.recordHandHistory('test', legacy);
    const saved = db.getRoomHandHistory('test');
    assert.equal(saved.length, 1);
    assert.ok(saved[0].players.every((p) => p.holeCards === null));
    assert.throws(() =>
      db.runInTransaction(() => {
        db.recordHandHistory('test', { ...legacy, handNumber: 2 });
        throw Error('rollback');
      }),
    );
    assert.deepEqual(db.getRoomHandHistory('test'), saved);
  } finally {
    db.close();
  }
});
test('native coach and model timeout keep legal local action', async () => {
  const t = table(4);
  switchRules(t, '0', 'shortdeck-v1', 0);
  let localSeed = 37;
  startNewHand(t, () => (localSeed = (localSeed * 16807) % 2147483647) / 2147483647);
  while (t.phase === 'preflop') {
    const id = t.currentTurnPlayerId!;
    applyPlayerAction(t, id, { type: getAvailableActions(t, id)?.canCheck ? 'check' : 'call' });
  }
  const botId = t.currentTurnPlayerId!;
  const opt = { state: t, botId, rng: () => 0.95, enableLlm: true };
  const baseline = await chooseBotActionWithAiEnhancement({ ...opt, deepseekApiKey: '' });
  const holeCards = t.players.find((p) => p.id === botId)!.holeCards;
  const coach = evaluateGtoSpot({
    ruleSetId: 'shortdeck-v1',
    holeCards,
    communityCards: t.communityCards,
  });
  assert.ok(coach.ok && coach.rationale.includes('短牌'));
  assert.equal(validateSpotRequest({ ruleSetId: 'shortdeck-v1' }).ok, false);
  const view = sanitizeTableForPlayer(t, botId);
  assert.ok(view.players.every((p) => p.id === botId || !p.holeCards));
  const original = globalThis.fetch;
  let called = false;
  try {
    globalThis.fetch = async (_url, init) =>
      new Promise((_resolve, reject) => {
        called = true;
        init?.signal?.addEventListener('abort', () => reject(new Error('timeout')));
      });
    const keepAlive = setTimeout(() => {}, 2000);
    try {
      const timeout = await chooseBotActionWithAiEnhancement({
        ...opt,
        deepseekApiKey: 'test',
        timeoutMs: 500,
      });
      assert.ok(called);
      assert.deepEqual(timeout, baseline);
    } finally {
      clearTimeout(keepAlive);
    }
  } finally {
    globalThis.fetch = original;
  }
});

test('T7s river: three seats, one opponent left, call 340 into 880', () => {
  const t = table(3);
  switchRules(t, '0', 'shortdeck-v1', 0);
  startNewHand(t, () => 0.42);
  const deck = createDeck(() => 0.42, 'shortdeck-v1');
  const take = (rank: number, suit: Card['suit']) => {
    const i = deck.findIndex((c) => c.rank === rank && c.suit === suit);
    assert.ok(i >= 0);
    return deck.splice(i, 1)[0];
  };
  const board = [
    take(7, 'diamonds'),
    take(10, 'diamonds'),
    take(6, 'clubs'),
    take(13, 'clubs'),
    take(12, 'hearts'),
  ];
  const hero = [take(10, 'clubs'), take(7, 'clubs')];
  t.players[0].holeCards = hero;
  t.players[1].holeCards = [take(11, 'clubs'), take(9, 'clubs')];
  t.players[2].holeCards = deck.splice(0, 2);
  t.deck = [deck[0], ...board.slice(0, 3), deck[1], board[3], deck[2], board[4]].reverse();
  assert.ok(applyPlayerAction(t, '1', { type: 'raise', amount: 255 }).ok);
  assert.ok(applyPlayerAction(t, '2', { type: 'fold' }).ok);
  assert.ok(applyPlayerAction(t, '0', { type: 'call' }).ok);
  while (t.phase !== 'river')
    assert.ok(applyPlayerAction(t, t.currentTurnPlayerId!, { type: 'check' }).ok);
  assert.equal(t.pot, 540);
  assert.ok(applyPlayerAction(t, '1', { type: 'raise', amount: 340 }).ok);
  assert.ok(applyPlayerAction(t, '0', { type: 'call' }).ok);
  const report = generateHandReview({ record: t.handHistory[0], heroId: '0' })!;
  const decision = report.streets.find((s) => s.street === 'river')!.heroDecisions[0];
  assert.equal(decision.evidence.potBefore, 880);
  assert.equal(decision.evidence.estimatedEquityPct, 72.4);
  assert.ok(decision.evidence.rangeEquityPct! < 72.4);
  assert.ok(decision.evidence.rangeEquityPct! > decision.evidence.potOddsPct);
  assert.equal(decision.evidence.rangeLines?.length, 1);
  assert.match(decision.evidence.rangeLines![0], /翻前下注.*翻牌过牌.*转牌过牌.*河牌下注63%池/);
  const earlier = report.streets.find((s) => s.street === 'turn')!.heroDecisions[0];
  assert.ok(!earlier.evidence.rangeLines![0].includes('河牌'));
  const hidden = structuredClone(t.handHistory[0]);
  for (const p of hidden.players) if (p.id !== '0') p.holeCards = null;
  const replay = generateHandReview({ record: hidden, heroId: '0' })!;
  assert.deepEqual(
    replay.streets.find((s) => s.street === 'river')!.heroDecisions[0].evidence,
    decision.evidence,
  );
  assert.equal(decision.recommendedAction, 'call');
  assert.equal(decision.verdict, 'optimal');
  const wb = buildGtoSpotWorkbench({ report, decision });
  const cell = wb.gtoMatrix.find((c) => c.hand === 'T7s')!;
  assert.equal(cell.combos, 3);
  assert.equal(cell.mix.call, 100);
  assert.equal(wb.recommendedAction, 'call');
  assert.equal(
    wb.gtoMatrix.reduce((n, c) => n + c.combos, 0),
    465,
  );
  const coach = evaluateGtoSpot({
    ruleSetId: 'shortdeck-v1',
    holeCards: hero,
    communityCards: board,
    opponents: 1,
    toCall: 340,
    pot: 880,
  });
  assert.ok(coach.ok);
  assert.equal(coach.recommendedAction, 'call');
});

test('short ranges: sizing, seat isolation and earlier aggression change a river decision', () => {
  const board: Card[] = [
    { rank: 7, suit: 'diamonds' },
    { rank: 10, suit: 'diamonds' },
    { rank: 6, suit: 'clubs' },
    { rank: 13, suit: 'clubs' },
    { rank: 12, suit: 'hearts' },
  ];
  const ranges = new ShortRanges();
  const evaluate = (id: string) =>
    equityStats({
      ruleSetId: 'shortdeck-v1',
      holeCards: [
        { rank: 7, suit: 'clubs' },
        { rank: 10, suit: 'clubs' },
      ],
      board,
      opponentCount: 1,
      seatWeights: ranges.snapshot([id]).weights,
    });
  ranges.observe('small', '甲', board, 'raise', 0.25, 0);
  ranges.observe('big', '乙', board, 'raise', 2, 0);
  assert.ok(evaluate('big').equity < evaluate('small').equity);
  assert.equal(evaluate('other').equity, evaluate('other').uniformEquity);
  for (const n of [3, 4]) {
    ranges.observe('barrel', '丙', board.slice(0, n), 'raise', 1, 0);
    ranges.observe('delayed', '丁', board.slice(0, n), 'check', 0, 0);
  }
  for (const id of ['barrel', 'delayed']) ranges.observe(id, id, board, 'raise', 0.63, 0);
  const weighted = evaluate('barrel');
  assert.equal(weighted.samples, 406);
  const price = 63 / (100 + 63 + 63);
  assert.equal(shortRiverAction(weighted, price, true), 'fold');
  assert.equal(shortRiverAction(evaluate('delayed'), price, true), 'call');
  assert.ok(weighted.equity < evaluate('delayed').equity);
  assert.ok(weighted.uniformEquity > 0.5);
});

test('short low ace, tie on board, odd chip, maximum capacity and no look-ahead', () => {
  const t = table(3);
  switchRules(t, '0', 'shortdeck-v1', 0);
  updateTableBlindSettings(t, { smallBlind: 1, bigBlind: 10 });
  startNewHand(t, rng);
  assert.ok(Object.isFrozen(t.handRules));
  const deck = createDeck(rng, 'shortdeck-v1');
  const board = deck.filter((c) => c.suit === 'hearts' && c.rank >= 10);
  const rest = deck.filter((c) => !board.includes(c));
  for (const p of t.players) p.holeCards = rest.splice(0, 2);
  t.deck = [rest[0], ...board.slice(0, 3), rest[1], board[3], rest[2], board[4]].reverse();
  applyPlayerAction(t, '1', { type: 'call' });
  applyPlayerAction(t, '2', { type: 'fold' });
  while (t.currentTurnPlayerId)
    assert.ok(applyPlayerAction(t, t.currentTurnPlayerId, { type: 'check' }).ok);
  assert.equal(t.winners.find((w) => w.playerId === '1')?.amount, 12);
  assert.equal(t.winners.find((w) => w.playerId === '0')?.amount, 11);
  const record = t.handHistory[0];
  const first = generateHandReview({ record, heroId: '1' })!.streets[0].heroDecisions[0];
  const changed = generateHandReview({
    record: { ...record, communityCards: rest.slice(5, 10), winners: [] },
    heroId: '1',
  })!.streets[0].heroDecisions[0];
  assert.deepEqual(first, changed);
  assert.equal(first.evidence.toCall, 10);
  const u = table(14);
  switchRules(u, '0', 'shortdeck-v1', 0);
  assert.equal(addPlayerToTable(u, { id: 'extra', name: 'Extra' }).ok, false);
  startNewHand(u, rng);
  while (u.currentTurnPlayerId) {
    const id = u.currentTurnPlayerId;
    assert.ok(
      applyPlayerAction(u, id, { type: getAvailableActions(u, id)?.canCheck ? 'check' : 'call' }).ok,
    );
  }
  assert.equal(u.deck.length, 0);
  const suited = deck.filter((c) => c.suit === 'clubs');
  const low = suited.filter((c) => c.rank === 14 || c.rank <= 9);
  assert.equal(evaluateBestHand(low, 'shortdeck-v1').category, 8);
  assert.ok(
    evaluateBestHand(low, 'shortdeck-v1').score <
      evaluateBestHand(
        suited.filter((c) => c.rank <= 10),
        'shortdeck-v1',
      ).score,
  );
  assert.throws(() => evaluateBestHand([...low, low[0]], 'shortdeck-v1'));
});
