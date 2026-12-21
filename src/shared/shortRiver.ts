import { evaluateBestHand } from './handEvaluator';
import type { Card, Rank } from './types';

// Heads-up facing a river bet. Uniform hands price a call, but do not
// describe who calls a raise. Only suggest a value raise with no losing
// matchups and some outright wins. A board that always chops is a call.
export function shortRiverAction(
  stats: { equity: number; win: number; tie: number },
  potOdds: number,
  canRaise: boolean,
) {
  if (stats.equity < potOdds) return 'fold';
  if (canRaise && stats.win > 0 && stats.win + stats.tie >= 1 - 1e-12) return 'raise';
  return 'call';
}

// Score each legal holding once, then compare only disjoint pairs.
// Each cell counts decisions across suits, not solver mixing frequencies.
export function riverDeck(board: Card[]) {
  const deck: Card[] = [];
  for (let rank = 14; rank >= 6; rank--) {
    for (const suit of ['spades', 'clubs', 'diamonds', 'hearts'] as const) {
      if (!board.some((c) => c.rank === rank && c.suit === suit))
        deck.push({ rank: rank as Rank, suit });
    }
  }
  return deck;
}

export function shortRiverCells(board: Card[], potOdds: number, canRaise: boolean, weights?: number[]) {
  const deck = riverDeck(board);
  const hands = [];
  for (let i = 0; i < deck.length; i++) {
    for (let j = i + 1; j < deck.length; j++) {
      const a = deck[i],
        b = deck[j];
      const high = 14 - a.rank,
        low = 14 - b.rank;
      const index = a.suit === b.suit ? high * 9 + low : low * 9 + high;
      const score = evaluateBestHand([...board, a, b], 'shortdeck-v1').score;
      hands.push({ index, score, mask: (1 << i) | (1 << j), weight: weights?.[hands.length] ?? 1 });
    }
  }
  const cells = Array.from({ length: 81 }, () => ({
    counts: { raise: 0, call: 0, check: 0, fold: 0 },
    equitySum: 0,
    combos: 0,
  }));
  for (const hero of hands) {
    let wins = 0,
      ties = 0,
      total = 0;
    for (const other of hands) {
      if (hero.mask & other.mask) continue;
      total += other.weight;
      if (hero.score > other.score) wins += other.weight;
      else if (hero.score === other.score) ties += other.weight;
    }
    const stats = { win: wins / total, tie: ties / total, equity: (wins + ties / 2) / total };
    const cell = cells[hero.index];
    cell.equitySum += stats.equity;
    cell.combos++;
    cell.counts[shortRiverAction(stats, potOdds, canRaise)]++;
  }
  return cells;
}
