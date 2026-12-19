import { serverRequest } from './accountApi';
import type { BoxReward, CharmId, ItemCopy } from './mysteryShop';

export interface ArenaInventory {
  charms: CharmId[];
  coins: number;
}

export function fetchArenaInventory() {
  return serverRequest<ArenaInventory>('shop/arena-inventory');
}

export function openAccountChest(boxId: string, requestId: string) {
  return serverRequest<ArenaInventory & {
    id: string; boxName: string; rewards: BoxReward[]; copies: ItemCopy[];
  }>(`shop/chests/${boxId}/open`, { requestId });
}
