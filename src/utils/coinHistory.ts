import type { CoinTransaction } from '../types';

const sourceLabels: Record<CoinTransaction['type'], string> = {
  box_reward: 'Mystery chest reward',
  box_purchase: 'Mystery chest purchase',
  daily_spin: 'Lucky Spin reward',
  tournament_win: 'Tournament win',
  tournament_entry: 'Tournament entry',
  game_win: 'Game win',
  game_refund: 'Game entry returned',
  game_bet: 'Game entry',
  room_join: 'Room join reward',
  chat_reward: 'Chat reward',
  top_up: 'Coin top-up',
  vip_purchase: 'VIP purchase',
  gift_send: 'Gift sent',
  gift_receive: 'Gift received',
};

export function coinSource({ type, description }: CoinTransaction): string {
  // Older records used generic game and coin types for these rewards.
  if (type === 'game_win' && /tournament/i.test(description)) return sourceLabels.tournament_win;
  if (type === 'game_bet' && /tournament/i.test(description)) return sourceLabels.tournament_entry;
  if (type === 'game_win' && /entry returned|draw|refund/i.test(description)) return sourceLabels.game_refund;
  if (type === 'game_win' && /spin wheel|lucky spin/i.test(description)) return sourceLabels.daily_spin;
  if (type === 'room_join' && /welcome starter/i.test(description)) return 'Welcome bonus';
  if (type === 'top_up' && /daily login/i.test(description)) return 'Daily login bonus';
  return sourceLabels[type] ?? 'Coin activity';
}
