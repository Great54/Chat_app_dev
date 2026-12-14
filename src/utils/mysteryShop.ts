import { orchidCompanions, orchidItems, tidalCompanions, tidalItems, solarCompanions, solarItems } from './chestCatalog';
import { createId } from './createId';

function catalogIds<T extends Record<string, string>>(catalog: T) {
  return Object.keys(catalog) as (keyof T & string)[];
}

function catalogRewards<T extends Record<string, string>, Details>(
  catalog: T, details: Details,
): { [Id in keyof T]: { name: T[Id] } & Details } {
  return Object.fromEntries(catalogIds(catalog).map(id => [id, { name: catalog[id], ...details }])) as
    { [Id in keyof T]: { name: T[Id] } & Details };
}

const existingCharms = {
  dragon: { name: 'Dragon', symbol: '🐉', color: '#6ee7b7', origin: 'Tidal Casket' },
  santa: { name: 'Santa Claus', symbol: '🎅', color: '#fda4af', origin: 'Solar Reliquary' },
  horse: { name: 'Horse', symbol: '🐎', color: '#bae6fd', origin: 'Tidal Casket' },
  princess: { name: 'Princess', symbol: '👸', color: '#f9a8d4', origin: 'Orchid Cache' },
  naruto: { name: 'Naruto', symbol: '🥷', color: '#fdba74', origin: 'Solar Reliquary' },
  doraemon: { name: 'Doraemon', symbol: '🔔', color: '#7dd3fc', origin: 'Tidal Casket' },
  pussInBoots: { name: 'Puss in Boots', symbol: '🐈', color: '#fcd49d', origin: 'Orchid Cache' },
} as const;

export const CHARMS = {
  ...existingCharms,
  ...catalogRewards(orchidCompanions, { origin: 'Orchid Cache', symbol: '✨', color: '#f9a8d4' }),
  ...catalogRewards(tidalCompanions, { origin: 'Tidal Casket', symbol: '✨', color: '#7dd3fc' }),
  ...catalogRewards(solarCompanions, { origin: 'Solar Reliquary', symbol: '✨', color: '#fdba74' }),
};

export const INLAYS = {
  moon: { name: 'Moon', symbol: 'moon', color: '#8551d4' },
  star: { name: 'Star', symbol: 'star', color: '#d98b18' },
  sun: { name: 'Sun', symbol: 'sun', color: '#dc6624' },
  rose: { name: 'Rose', symbol: 'rose', color: '#cb3561' },
  crown: { name: 'Crown', symbol: 'crown', color: '#ac6d17' },
  heart: { name: 'Simple Heart', symbol: 'heart', color: '#8f4370' },
  brightHeart: { name: 'Bright Heart', symbol: 'brightHeart', color: '#df2368' },
  yellowHeart: { name: 'Yellow Heart', symbol: 'yellowHeart', color: '#e1a100' },
  ...catalogRewards(orchidItems, { color: '#be4876' }),
  ...catalogRewards(tidalItems, { color: '#2280a0' }),
  ...catalogRewards(solarItems, { color: '#b66b21' }),
} as const;

export type CharmId = keyof typeof CHARMS;
export type InlayId = keyof typeof INLAYS;

const existingPortraits = {
  dragon: '/shop/dragon-portrait.png',
  santa: '/shop/santa-portrait.png',
  horse: '/shop/horse-portrait.png',
  princess: '/shop/princess-portrait.png',
  naruto: '/shop/naruto-pose.png',
  doraemon: '/shop/doraemon.png',
  pussInBoots: '/shop/puss-in-boots.png',
} as const satisfies Record<keyof typeof existingCharms, string>;

export function companionPortrait(id: CharmId) {
  return Object.prototype.hasOwnProperty.call(existingPortraits, id)
    ? existingPortraits[id as keyof typeof existingPortraits]
    : `/shop/chest-rewards/${id}.png`;
}

export const ITEM_LIFETIME_MS = 24 * 60 * 60 * 1000;

export interface ItemCopy {
  copyId: string;
  itemId: InlayId;
  expiresAt: number;
}

export interface Collection {
  charms: CharmId[];
  inlays: ItemCopy[];
  featuredCharm?: CharmId;
  charmInlays: Partial<Record<CharmId, InlayId>>;
}

export const EMPTY_COLLECTION: Collection = { charms: [], inlays: [], charmInlays: {} };

const retiredCharms: Partial<Record<string, InlayId>> = { mooncomb: 'moon', tideglass: 'star', sunforge: 'sun' };
const retiredItems: Partial<Record<string, InlayId>> = { petalthread: 'rose', prismink: 'star', cinderlace: 'sun' };

type SavedCollection = Omit<Collection, 'inlays'> & { inlays: (ItemCopy | InlayId)[] };

function resolveItemId(id: string): InlayId | undefined {
  return Object.prototype.hasOwnProperty.call(INLAYS, id) ? id as InlayId : retiredItems[id];
}

export function migrateCollection(collection: SavedCollection, legacyStart: number): Collection {
  const isCharm = (id: string): id is CharmId => Object.prototype.hasOwnProperty.call(CHARMS, id);
  const charms = collection.charms.filter(isCharm);
  const legacyExpiry = legacyStart + ITEM_LIFETIME_MS;
  const savedItems = [
    ...collection.inlays,
    ...collection.charms.filter(id => !isCharm(id)).flatMap(id => retiredCharms[id] ?? []),
  ];
  const inlays = savedItems.flatMap((saved, index): ItemCopy[] => {
    if (typeof saved !== 'string') return [saved];
    const itemId = resolveItemId(saved);
    return itemId ? [{ itemId, copyId: `legacy:${index}:${itemId}`, expiresAt: legacyExpiry }] : [];
  });
  const charmInlays: Collection['charmInlays'] = {};
  for (const charmId of charms) {
    const previous = collection.charmInlays[charmId];
    if (previous) charmInlays[charmId] = resolveItemId(previous);
  }
  return {
    charms, inlays, charmInlays,
    featuredCharm: collection.featuredCharm && charms.includes(collection.featuredCharm)
      ? collection.featuredCharm : undefined,
  };
}

export function longestLastingItem(inlays: ItemCopy[]): ItemCopy | undefined {
  return inlays.reduce<ItemCopy | undefined>((best, copy) =>
    !best || copy.expiresAt > best.expiresAt ? copy : best, undefined);
}

export function expireCollection(collection: Collection, now = Date.now()): Collection {
  const inlays = collection.inlays.filter(copy => copy.expiresAt > now);
  const fallback = longestLastingItem(inlays)?.itemId;
  const charmInlays = { ...collection.charmInlays };
  let changed = inlays.length !== collection.inlays.length;

  for (const charmId of collection.charms) {
    const equipped = charmInlays[charmId];
    if (equipped && !inlays.some(copy => copy.itemId === equipped)) {
      charmInlays[charmId] = fallback;
      changed = true;
    }
  }

  return changed ? { ...collection, inlays, charmInlays } : collection;
}

export function itemStacks(inlays: ItemCopy[]) {
  const stacks = new Map<InlayId, ItemCopy[]>();
  for (const copy of inlays) {
    const stack = stacks.get(copy.itemId) ?? [];
    stack.push(copy);
    stacks.set(copy.itemId, stack);
  }
  return stacks;
}

interface MysteryBox {
  id: string;
  name: string;
  image: string;
  price: number;
  coins: number;
  charms: readonly [CharmId, ...CharmId[]];
  items: readonly [InlayId, ...InlayId[]];
}

export const MYSTERY_BOXES: readonly MysteryBox[] = [
  { id: 'orchid', name: 'Orchid Cache', image: '/shop/orchid.png', price: 35, coins: 20,
    charms: ['princess', 'pussInBoots', ...catalogIds(orchidCompanions)],
    items: ['moon', 'rose', 'heart', 'brightHeart', ...catalogIds(orchidItems)] },
  { id: 'tidal', name: 'Tidal Casket', image: '/shop/tidal.png', price: 75, coins: 45,
    charms: ['dragon', 'horse', 'doraemon', ...catalogIds(tidalCompanions)],
    items: ['moon', 'star', 'heart', 'yellowHeart', ...catalogIds(tidalItems)] },
  { id: 'solar', name: 'Solar Reliquary', image: '/shop/solar.png', price: 120, coins: 80,
    charms: ['santa', 'naruto', ...catalogIds(solarCompanions)],
    items: ['sun', 'crown', 'brightHeart', 'yellowHeart', ...catalogIds(solarItems)] },
];

export const BOX_ODDS = { charm: 45, item: 30, coins: 25 };
export type BoxReward =
  | { kind: 'charm'; id: CharmId }
  | { kind: 'item'; id: InlayId }
  | { kind: 'coins'; amount: number; duplicate?: string };

export interface ScratchPack {
  id: string;
  boxName: string;
  rewards: BoxReward[];
  revealed: number[];
}

export function openMysteryBox(box: MysteryBox, collection: Collection, random = Math.random) {
  const now = Date.now();
  collection = expireCollection(collection, now);
  const count = Math.floor(random() * 3) + 1;
  const rewards: BoxReward[] = [];

  for (let index = 0; index < count; index += 1) {
    const roll = random() * 100;
    if (roll < BOX_ODDS.charm) {
      const id = box.charms[Math.floor(roll * box.charms.length / BOX_ODDS.charm)];
      if (collection.charms.includes(id)) {
        rewards.push({ kind: 'coins', amount: box.coins, duplicate: CHARMS[id].name });
      } else {
        collection = { ...collection, charms: [...collection.charms, id] };
        rewards.push({ kind: 'charm', id });
      }
    } else if (roll < BOX_ODDS.charm + BOX_ODDS.item) {
      const id = box.items[Math.floor((roll - BOX_ODDS.charm) * box.items.length / BOX_ODDS.item)];
      const { featuredCharm, charmInlays } = collection;
      collection = {
        ...collection,
        inlays: [...collection.inlays, { copyId: createId(), itemId: id, expiresAt: now + ITEM_LIFETIME_MS }],
        charmInlays: featuredCharm && !charmInlays[featuredCharm] ? { ...charmInlays, [featuredCharm]: id } : charmInlays,
      };
      rewards.push({ kind: 'item', id });
    } else {
      rewards.push({ kind: 'coins', amount: box.coins });
    }
  }

  return { collection, rewards };
}

export function selectFeaturedCharm(collection: Collection, charmId: CharmId): Collection {
  collection = expireCollection(collection);
  if (!collection.charms.includes(charmId)) return collection;
  if (collection.featuredCharm === charmId) return { ...collection, featuredCharm: undefined };
  const inlay = collection.charmInlays[charmId] ?? longestLastingItem(collection.inlays)?.itemId;
  return {
    ...collection,
    featuredCharm: charmId,
    charmInlays: { ...collection.charmInlays, [charmId]: inlay },
  };
}

export function equipCharmInlay(collection: Collection, charmId: CharmId, inlayId?: InlayId): Collection {
  collection = expireCollection(collection);
  if (!collection.charms.includes(charmId) || (inlayId && !collection.inlays.some(copy => copy.itemId === inlayId))) return collection;
  return { ...collection, charmInlays: { ...collection.charmInlays, [charmId]: inlayId } };
}
