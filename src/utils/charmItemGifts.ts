import type { User } from '../types';
import { CHARMS, EMPTY_COLLECTION, INLAYS, ITEM_LIFETIME_MS, expireCollection, type CharmId, type InlayId } from './mysteryShop';

export const CHARM_GIFT_KEY = 'genc_charm_item_gifts';

export interface CharmItemGift {
  id: string;
  senderId: string;
  senderName: string;
  recipientId: string;
  charmId: CharmId;
  itemId: InlayId;
  sentAt: string;
  itemCopyId?: string;
  expiresAt?: number;
}

export function loadCharmGifts(): CharmItemGift[] {
  const saved = localStorage.getItem(CHARM_GIFT_KEY);
  return saved ? JSON.parse(saved) : [];
}

export function giftItemExpiry(gift: CharmItemGift) {
  return gift.expiresAt ?? Date.parse(gift.sentAt) + ITEM_LIFETIME_MS;
}

export function applyCharmGifts(user: User, gifts: CharmItemGift[], now = Date.now()): User {
  const pending = gifts.slice(user.charmGiftCursor ?? 0);
  let collection = user.collection;

  for (const gift of pending) {
    if (gift.recipientId === user.id && giftItemExpiry(gift) > now) {
      const current = collection ?? EMPTY_COLLECTION;
      const copy = { copyId: gift.id, itemId: gift.itemId, expiresAt: giftItemExpiry(gift) };
      collection = { ...current, inlays: [...current.inlays, copy] };
    } else if (gift.senderId === user.id && collection) {
      const index = collection.inlays.findIndex(copy => gift.itemCopyId ? copy.copyId === gift.itemCopyId : copy.itemId === gift.itemId);
      if (index >= 0) collection = { ...collection, inlays: collection.inlays.filter((_, position) => position !== index) };
    }
  }

  if (collection) collection = expireCollection(collection, now);
  if (!pending.length && collection === user.collection) return user;
  return { ...user, collection, charmGiftCursor: gifts.length };
}

export function validateCharmGift(sender: User, recipient: User | undefined, charmId: CharmId, itemId: InlayId) {
  if (!recipient || sender.id === recipient.id) return 'Choose another user’s companion.';
  if (!(Object.prototype.hasOwnProperty.call(CHARMS, charmId)) || recipient.collection?.featuredCharm !== charmId) {
    return 'Their featured companion changed. Reopen their profile and try again.';
  }
  if (!Object.prototype.hasOwnProperty.call(INLAYS, itemId) || !sender.collection?.inlays.some(copy => copy.itemId === itemId && copy.expiresAt > Date.now())) {
    return 'You don’t have a copy of that item to give.';
  }
  return null;
}
