import type { Card } from './types';
export type RuleSetId = 'standard-v1' | 'shortdeck-v1';
export const classic: RuleSetId = 'standard-v1';
export const six: RuleSetId = 'shortdeck-v1';
export const shortRoomDefaults = {
  ruleSetId: six,
  smallBlind: 5,
  bigBlind: 5,
  startingChips: 1000,
  turnTimeoutSec: 0,
  allowRebuy: true,
  botAutoReveal: true,
} as const;
export function validateCards(cards: Card[], id: RuleSetId) {
  if (id !== classic && id !== six) throw Error('未知玩法，请升级客户端');
  const seen = new Set<string>();
  for (const { suit, rank } of cards) {
    const key = suit + rank;
    if (
      !['spades', 'hearts', 'diamonds', 'clubs'].includes(suit) ||
      !Number.isInteger(rank) ||
      rank < (id === six ? 6 : 2) ||
      rank > 14 ||
      seen.has(key)
    )
      throw Error('非法或重复牌');
    seen.add(key);
  }
}
export function stakes(t: { ruleSetId?: RuleSetId; smallBlind: number; bigBlind: number }) {
  return t.ruleSetId === six
    ? '短牌 · 前注 ' + t.smallBlind + ' / 按钮盲 ' + t.bigBlind
    : '长牌 · ' + t.smallBlind + '/' + t.bigBlind;
}
