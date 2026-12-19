import type { Card } from './types';

const windows = [
  [14, 6, 7, 8, 9],
  ...Array.from({ length: 5 }, (_, i) => [6, 7, 8, 9, 10].map((n) => i + n)),
];
export function hitRate(outs: number, remaining: number, streets: number) {
  let miss = 1;
  for (let i = 0; i < streets; i++) miss *= Math.max(0, 1 - outs / (remaining - i));
  return 1 - miss;
}
export function draws(cards: Card[]) {
  const ranks = new Set<number>(cards.map((c) => c.rank));
  const missing = windows.map((w) => w.filter((n) => !ranks.has(n)));
  const straight = new Set(
    missing.some((m) => !m.length) ? [] : missing.filter((m) => m.length === 1).flat(),
  );
  const suit = cards.find((c) => cards.filter((d) => d.suit === c.suit).length === 4)?.suit;
  const flush = suit ? 5 : 0;
  const outs = flush + straight.size * (suit ? 3 : 4);
  return { flush, outs, hit: hitRate(outs, 36 - cards.length, 7 - cards.length) };
}

// Heuristic ranking, not showdown equity.
export function shortScore(a: number, b: number, suited: boolean) {
  const connected = windows.filter((w) => w.includes(a) && w.includes(b)).length;
  return a === b
    ? 0.48 + 0.06 * (a - 6)
    : Math.min(0.94, 0.12 + 0.036 * (a + b - 12) + 0.05 * connected + (suited ? 0.12 : 0));
}
export function shortMix(score: number, pressure: number, late: boolean, free: boolean) {
  const reach = Math.max(0, Math.min(1, (score - 0.23 - pressure + (late ? 0.1 : 0)) * 2.6));
  const raise = Math.min(reach, Math.max(0, (score - 0.52 - pressure + (late ? 0.08 : 0)) * 2.4));
  return { raise, call: (free ? 1 : reach) - raise, fold: free ? 0 : 1 - reach };
}

// The call bucket represents checking if nothing is owed. An unavailable
// raise transfers its weight to continuing, without changing fold frequency.
export function shortPreflopStrategy(
  score: number,
  raises: number,
  potOdds: number,
  button: boolean,
  free: boolean,
  canRaise: boolean,
) {
  const mix = shortMix(score, raises * 0.07 + potOdds * 0.55 - 0.08, button, free);
  if (!canRaise) {
    mix.call += mix.raise;
    mix.raise = 0;
  }
  const recommended =
    mix.call >= Math.max(mix.raise, mix.fold)
      ? free
        ? 'check'
        : 'call'
      : mix.raise >= mix.fold
        ? 'raise'
        : 'fold';
  return { mix, recommended } as const;
}
