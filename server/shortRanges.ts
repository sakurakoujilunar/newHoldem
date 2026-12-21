import { encodeCardInt, evaluateCardsFast } from './gtoRanges';
import { shortScore, draws } from '../src/shared/shortStrategy';
import type { Card, Rank } from '../src/shared/types';

export type RangeAction = 'check' | 'call' | 'raise';

// Relative action likelihoods, not fitted population frequencies. Keep a
// nonzero bluff/trap component so one action never eliminates a legal hand.
function likelihood(action: RangeAction, strength: number, pressure: number, draw: number) {
  const aggression = 0.06 + 0.64 * strength ** (2 + pressure * 2) + 0.16 * draw;
  if (action === 'raise') return aggression;
  if (action === 'check') return 1 - aggression;
  const continuation = 0.1 + 0.9 / (1 + Math.exp(8 * (0.22 + pressure * 0.42 - strength - draw * 0.25)));
  return (1 - aggression) * continuation;
}

// One instance per replay. The board is supplied street by street. Never
// condition on a seat's revealed cards, final stack or showdown result.
export class ShortRanges {
  private seats = new Map<string, { weights: Float64Array; line: string[]; name: string }>();
  private boardKey = '';
  private combos: { a: number; b: number; score: number; draw: number; strength: number }[] = [];

  private prepare(board: Card[]) {
    const ids = board.map(encodeCardInt);
    const key = ids.join(',');
    if (this.combos.length && key === this.boardKey) return;
    this.boardKey = key;
    const deck: Card[] = [];
    for (const suit of ['spades', 'clubs', 'diamonds', 'hearts'] as const)
      for (let rank = 6; rank <= 14; rank++) {
        const card = { suit, rank: rank as Rank };
        if (!ids.includes(encodeCardInt(card))) deck.push(card);
      }
    const combos = [];
    for (let i = 0; i < deck.length; i++)
      for (let j = 0; j < i; j++) {
        const x = deck[i],
          y = deck[j];
        const a = encodeCardInt(x),
          b = encodeCardInt(y);
        const score = board.length
          ? evaluateCardsFast([a, b, ...ids], 2 + ids.length, 'shortdeck-v1')
          : shortScore(x.rank, y.rank, x.suit === y.suit);
        const draw = board.length && board.length < 5 ? draws([...board, x, y]).hit : 0;
        combos.push({ a, b, score, draw, strength: 0 });
      }
    combos.sort((x, y) => x.score - y.score);
    for (let i = 0; i < combos.length;) {
      let end = i + 1;
      while (end < combos.length && combos[end].score === combos[i].score) end++;
      const percentile = (i + end) / (2 * combos.length);
      while (i < end) combos[i++].strength = percentile;
    }
    this.combos = combos;
  }

  observe(
    id: string,
    name: string,
    board: Card[],
    action: RangeAction,
    fraction: number,
    raises: number,
  ) {
    this.prepare(board);
    const seat = this.seats.get(id) ?? {
      name,
      weights: new Float64Array(52 * 52).fill(1),
      line: [] as string[],
    };
    const pressure = Math.min(1, fraction / (1 + fraction) + raises * 0.12);
    const street = ['翻前', '', '', '翻牌', '转牌', '河牌'][board.length];
    const label = action === 'check' ? '过牌' : action === 'call' ? '跟注' : raises ? '加注' : '下注';
    seat.line.push(street + label + (action === 'raise' ? Math.round(fraction * 100) + '%池' : ''));
    let max = 0;
    for (const { a, b, strength, draw } of this.combos) {
      const value = seat.weights[a * 52 + b] * likelihood(action, strength, pressure, draw);
      seat.weights[a * 52 + b] = seat.weights[b * 52 + a] = value;
      max = Math.max(max, value);
    }
    for (const { a, b } of this.combos)
      seat.weights[a * 52 + b] = seat.weights[b * 52 + a] = Math.max(
        1e-6,
        seat.weights[a * 52 + b] / max,
      );
    this.seats.set(id, seat);
  }

  snapshot(ids: string[]) {
    const seats = ids.map((id) => this.seats.get(id));
    return {
      weights: seats.map((s) => s?.weights),
      lines: seats.flatMap((s) => (s ? [s.name + ' · ' + s.line.join(' → ')] : [])),
    };
  }
}
