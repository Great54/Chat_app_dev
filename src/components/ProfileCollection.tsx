import { useState } from 'react';
import { giftItemExpiry, type CharmItemGift } from '../utils/charmItemGifts';
import ItemExpiry from './ItemExpiry';
import CollectibleItem from './CollectibleItem';
import { AnimatedCharm, CollectionPreviewDialog, type CollectionPreview } from './CharmDisplay';
import {
  CHARMS, INLAYS, equipCharmInlay, itemStacks, selectFeaturedCharm,
  type Collection,
} from '../utils/mysteryShop';

interface Props {
  tab: 'charms' | 'items';
  collection: Collection;
  onChange: (collection: Collection) => void;
  receivedItems?: CharmItemGift[];
  onOpenShop?: () => void;
}

export default function ProfileCollection({ tab, collection, onChange, receivedItems = [], onOpenShop }: Props) {
  const [preview, setPreview] = useState<CollectionPreview | null>(null);
  const featured = collection.featuredCharm;
  const equipped = featured ? collection.charmInlays[featured] : undefined;
  const items = itemStacks(collection.inlays);
  const charmsTab = tab === 'charms';
  const empty = charmsTab ? !collection.charms.length : !items.size;

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-5">
      <div>
        <h3 className="font-bold text-slate-900">{charmsTab ? 'Your companions' : 'Your items'}</h3>
        <p className="mt-1 text-sm text-slate-600">
          {charmsTab ? 'Choose one companion to show on your public profile.'
            : featured ? `Choose an item to display on ${CHARMS[featured].name}.`
              : 'Feature a companion in the Companions tab before equipping an item.'}
        </p>
      </div>

      {empty && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-violet-50 p-4">
          <p className="text-sm text-slate-700">{charmsTab ? 'No companions collected yet.' : 'No items collected yet.'}</p>
          {onOpenShop && <button type="button" onClick={onOpenShop} className="text-sm font-bold text-violet-800 underline">Browse mystery boxes</button>}
        </div>
      )}

      <ul className="collection-grid">
        {charmsTab ? collection.charms.map((id) => (
          <li key={id} className="collection-card">
            <button type="button" className="collection-card__preview" aria-label={`Enlarge ${CHARMS[id].name}`}
              onClick={() => setPreview({ kind: 'companion', id })}>
              <AnimatedCharm charmId={id} inlayId={collection.charmInlays[id]} className="collection-card__art" />
              <span className="break-words text-xs font-bold sm:text-sm">{CHARMS[id].name}</span>
            </button>
            <button type="button" aria-pressed={featured === id} onClick={() => onChange(selectFeaturedCharm(collection, id))}
              className="mt-auto min-h-8 rounded-lg border border-violet-300 bg-white px-1 py-1 text-[10px] font-bold text-violet-900 aria-pressed:bg-violet-200">
              {featured === id ? 'Remove highlight' : 'Feature'}
            </button>
          </li>
        )) : [...items].map(([id, copies]) => (
          <li key={id} className="collection-card">
            <button type="button" className="collection-card__preview" aria-label={`Enlarge ${INLAYS[id].name}`}
              onClick={() => setPreview({ kind: 'item', id })}>
              <CollectibleItem id={id} className="collection-card__art" />
              <span className="break-words text-xs font-bold sm:text-sm">{INLAYS[id].name} {copies.length > 1 && `×${copies.length}`}</span>
            </button>
            {copies.map(copy => <ItemExpiry key={copy.copyId} expiresAt={copy.expiresAt} />)}
            <button type="button" aria-pressed={equipped === id} disabled={!featured}
              onClick={() => featured && onChange(equipCharmInlay(collection, featured, equipped === id ? undefined : id))}
              className="mt-auto min-h-8 rounded-lg border border-violet-300 bg-white px-1 py-1 text-[10px] font-bold text-violet-900 aria-pressed:bg-violet-200 disabled:opacity-50">
              {equipped === id ? 'Remove item' : 'Equip'}
            </button>
          </li>
        ))}
      </ul>

      {preview && (preview.kind === 'companion' || items.has(preview.id)) && <CollectionPreviewDialog selection={preview}
        inlayId={preview.kind === 'companion' ? collection.charmInlays[preview.id] : undefined}
        onClose={() => setPreview(null)} />}

      {!charmsTab && (
        <section className="space-y-3 border-t border-slate-200 pt-4" aria-label="Received items">
          <h4 className="font-bold text-slate-900">Received items</h4>
          {!receivedItems.length && <p className="text-sm text-slate-600">No items have been sent to your companions yet.</p>}
          <ul className="collection-grid">
            {[...receivedItems].reverse().map((gift) => (
              <li key={gift.id} className="collection-card">
                <button type="button" className="collection-card__preview" aria-label={`Enlarge ${INLAYS[gift.itemId].name}`}
                  onClick={() => setPreview({ kind: 'item', id: gift.itemId })}>
                  <CollectibleItem id={gift.itemId} className="collection-card__art" />
                </button>
                <div>
                  <p className="text-sm font-bold text-violet-950">{INLAYS[gift.itemId].name}</p>
                  <p className="break-words text-[10px] text-slate-700">From {gift.senderName} to {CHARMS[gift.charmId].name}</p>
                  <ItemExpiry expiresAt={giftItemExpiry(gift)} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
