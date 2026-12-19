import { createId } from '../utils/createId';
import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Coins, Sparkles, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import CollectibleItem from '../components/CollectibleItem';
import ItemExpiry from '../components/ItemExpiry';
import MysteryScratchDialog from '../components/MysteryScratchDialog';
import VipShopModal from '../components/VipShopModal';
import DailyLuckySpin from '../components/DailyLuckySpin';
import CharmDisplay, { AnimatedCharm, CollectionPreviewDialog, type CollectionPreview } from '../components/CharmDisplay';
import {
  CHARMS, companionPortrait, EMPTY_COLLECTION, INLAYS, MYSTERY_BOXES, equipCharmInlay, itemStacks, selectFeaturedCharm,
  type CharmId, type InlayId,
} from '../utils/mysteryShop';

export default function ShopView() {
  const { user, buyMysteryBox, revealScratchCard, updateProfile } = useAuth();
  const boxRow = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<CollectionPreview | null>(null);
  const [vipOpen, setVipOpen] = useState(false);
  const [rewardBox, setRewardBox] = useState<(typeof MYSTERY_BOXES)[number]>();
  const rewardDialog = useRef<HTMLDialogElement>(null);
  const [activePackId, setActivePackId] = useState<string | null>(null);
  const pack = user.scratchPack;
  const pending = pack && pack.revealed.length < pack.rewards.length ? pack : undefined;
  const [error, setError] = useState('');
  const [buying, setBuying] = useState(false);
  const purchase = useRef<{ boxId: string; id: string }>();
  const collection = user.collection ?? EMPTY_COLLECTION;
  const featured = collection.featuredCharm;
  const ownedInlays = [...itemStacks(collection.inlays)];
  function featureCharm(charmId: CharmId) {
    updateProfile({ collection: selectFeaturedCharm(collection, charmId) });
  }

  function setInlay(charmId: CharmId, inlayId?: InlayId) {
    updateProfile({ collection: equipCharmInlay(collection, charmId, inlayId) });
  }

  useEffect(() => {
    if (rewardBox && rewardDialog.current && !rewardDialog.current.open) rewardDialog.current.showModal();
  }, [rewardBox]);

  async function openBox(boxId: string) {
    if (buying) return;
    if (purchase.current?.boxId !== boxId) purchase.current = { boxId, id: createId() };
    setBuying(true);
    setError('');
    try {
      const opened = await buyMysteryBox(boxId, purchase.current.id);
      purchase.current = undefined;
      if (opened) setActivePackId(opened.id);
      else setError('You don’t have enough coins to open this box.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not open the box.');
    } finally {
      setBuying(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-7 pb-24">
      <header className="rounded-3xl border border-violet-200 bg-[radial-gradient(ellipse_at_top_right,#e6d8ff,transparent_65%),linear-gradient(125deg,#ffffff,#f6f1ff)] px-5 py-7 sm:px-8 sm:py-9">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-violet-800">Shop</p>
            <h1 className="text-3xl font-black tracking-tight text-slate-900 sm:text-5xl">The Curio Vault</h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-700">
              Open a mystery box, collect companions and decorative items, then choose one companion to feature on your profile.
            </p>
          </div>
          <p className="flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-bold text-amber-900">
            <Coins aria-hidden="true" size={17} /> {user.coins.toLocaleString()} coins
          </p>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-200 bg-white px-5 py-4">
        <div><h2 className="font-bold text-violet-950">Memberships</h2><p className="text-sm text-slate-700">Vibez Pass and Vibez Premium are coming soon.</p></div>
        <button type="button" onClick={() => setVipOpen(true)} className="rounded-xl bg-violet-700 px-4 py-2 text-sm font-bold text-white hover:bg-violet-800">View Memberships</button>
      </div>
      <VipShopModal isOpen={vipOpen} onClose={() => setVipOpen(false)} />
      <DailyLuckySpin key={user.id} />

      <section aria-labelledby="mystery-boxes">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id="mystery-boxes" className="text-xl font-bold">Mystery boxes</h2>
          <button type="button" aria-label="Scroll right to see more mystery boxes"
            onClick={() => {
              const row = boxRow.current;
              const card = row?.firstElementChild;
              if (row && card) row.scrollBy({
                left: card.getBoundingClientRect().width + 16,
                behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
              });
            }}
            className="flex items-center gap-1 rounded-lg border border-violet-200 bg-white px-2 py-1 text-xs font-bold text-violet-800 hover:bg-violet-50">
            Scroll right <ChevronRight aria-hidden="true" size={16} />
          </button>
        </div>
        <div ref={boxRow} role="region" aria-label="Mystery box catalog" tabIndex={0}
          className="flex snap-x snap-mandatory gap-4 overflow-x-auto overscroll-x-contain pb-3 focus-visible:outline-2 focus-visible:outline-violet-500">
          {MYSTERY_BOXES.map((box) => {
            const charm = CHARMS[box.charms[0]];
            return (
              <article key={box.id} className="min-w-0 shrink-0 basis-[min(80%,22rem)] snap-start overflow-hidden rounded-2xl border border-slate-200 bg-white md:basis-[42%]">
                <div className="grid h-40 place-items-center border-b"
                  style={{ color: charm.color, borderColor: `${charm.color}35`, background: `radial-gradient(ellipse, ${charm.color}30, transparent 72%)` }}>
                  <img src={box.image} alt="" className="h-36 w-44 object-contain drop-shadow-lg" />
                </div>
                <div className="space-y-4 p-4">
                  <h3 className="text-lg font-bold text-slate-900">{box.name}</h3>
                  <button type="button" aria-label={`View rewards for ${box.name}`}
                    onClick={() => setRewardBox(box)}
                    className="rounded-lg border border-violet-100 bg-violet-50 px-3 py-2 text-xs font-bold text-violet-900 hover:bg-violet-100">
                    View rewards
                  </button>
                  <button type="button" disabled={buying || Boolean(pending) || user.coins < box.price}
                    aria-label={`Open ${box.name} for ${box.price} coins`}
                    onClick={() => openBox(box.id)}
                    className="w-full rounded-xl border border-current px-3 py-2.5 text-sm font-bold hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-50"
                    style={{ borderColor: charm.color }}>
                    {user.coins < box.price ? `Needs ${box.price} coins` : `Open for ${box.price} coins`}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-slate-600">Each box costs coins and contains 1–3 scratch cards. Each card can reveal a companion, item, or coins. Duplicate companions convert to coins. Duplicate items stack. Every item lasts 24 hours.</p>
        {error && <p role="alert" className="mt-3 text-sm text-rose-800">{error}</p>}
        {pending && <button type="button" onClick={() => setActivePackId(pending.id)}
          className="mt-3 rounded-xl bg-violet-700 px-4 py-2 text-sm font-bold text-white">Continue scratching {pending.boxName}</button>}
        {rewardBox && <dialog ref={rewardDialog} aria-labelledby="chest-reward-title"
          onCancel={(event) => { event.preventDefault(); setRewardBox(undefined); }}
          className="m-auto max-h-[88dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl bg-white p-4 text-slate-900 shadow-xl backdrop:bg-slate-950/55">
          <header className="flex items-center justify-between gap-3">
            <h3 id="chest-reward-title" className="text-lg font-black text-violet-950">{rewardBox.name} rewards</h3>
            <button type="button" onClick={() => setRewardBox(undefined)} aria-label="Close chest rewards"
              className="grid size-9 shrink-0 place-items-center rounded-lg bg-violet-50 hover:bg-violet-100">
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <h4 className="mt-4 text-sm font-bold">Possible companions ({rewardBox.charms.length})</h4>
          <ul className="collection-grid mt-2">
            {rewardBox.charms.map(id => <li key={id} className="collection-card">
              <img src={companionPortrait(id)} alt="" loading="lazy" className="mx-auto size-16 max-w-full object-contain" />
              <span className="break-words text-xs font-semibold">{CHARMS[id].name}</span>
            </li>)}
          </ul>
          <h4 className="mt-4 text-sm font-bold">Possible items ({rewardBox.items.length})</h4>
          <ul className="collection-grid mt-2">
            {rewardBox.items.map(id => <li key={id} className="collection-card">
              <CollectibleItem id={id} className="mx-auto size-14 max-w-full" />
              <span className="break-words text-xs font-semibold">{INLAYS[id].name}</span>
            </li>)}
          </ul>
        </dialog>}
        {pack && pack.id === activePackId && (
          <MysteryScratchDialog key={pack.id} pack={pack}
            onReveal={(index) => revealScratchCard(pack.id, index)}
            onClose={() => setActivePackId(null)} />
        )}
      </section>

      <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-3 sm:p-5" aria-labelledby="collection">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="collection" className="flex items-center gap-2 text-xl font-bold"><Sparkles aria-hidden="true" size={19} className="text-violet-300" /> My collection</h2>
          <p className="text-xs text-slate-600">{collection.charms.length} companions · {collection.inlays.length} items</p>
        </div>
        {featured && <CharmDisplay charmId={featured} inlayId={collection.charmInlays[featured]} light />}
        {!collection.charms.length && <p className="text-sm text-slate-600">Find a companion in a mystery box to start your display.</p>}
        <div className="collection-grid">
          {collection.charms.map((id) => (
            <article key={id} className="collection-card">
              <button type="button" className="collection-card__preview" aria-label={`Enlarge ${CHARMS[id].name}`}
                onClick={() => setPreview({ kind: 'companion', id })}>
                <AnimatedCharm charmId={id} inlayId={collection.charmInlays[id]} className="collection-card__art" />
                <span className="break-words text-xs font-bold sm:text-sm">{CHARMS[id].name}</span>
              </button>
              <button type="button" aria-pressed={featured === id} onClick={() => featureCharm(id)}
                className="min-h-8 rounded-lg border border-violet-300 bg-white px-1 py-1 text-[10px] font-bold text-violet-900 aria-pressed:bg-violet-200">
                {featured === id ? 'Remove highlight' : 'Feature'}
              </button>
              <select aria-label={`Item for ${CHARMS[id].name}`} value={collection.charmInlays[id] ?? ''}
                onChange={event => setInlay(id, ownedInlays.find(([item]) => item === event.target.value)?.[0])}
                className="mt-auto w-full rounded-md border border-violet-200 bg-white p-1.5 text-[10px] text-slate-900 sm:text-xs">
                <option value="">No item</option>
                {ownedInlays.map(([item]) => <option key={item} value={item}>{INLAYS[item].name}</option>)}
              </select>
            </article>
          ))}
        </div>
        {ownedInlays.length > 0 && <ul aria-label="Owned items" className="collection-grid">
          {ownedInlays.map(([id, copies]) => (
            <li key={id} className="collection-card">
              <button type="button" className="collection-card__preview" aria-label={`Enlarge ${INLAYS[id].name}`}
                onClick={() => setPreview({ kind: 'item', id })}>
                <CollectibleItem id={id} className="collection-card__art" />
                <span className="break-words text-xs font-bold sm:text-sm">{INLAYS[id].name}{copies.length > 1 && ` ×${copies.length}`}</span>
              </button>
              <ItemExpiry expiresAt={Math.min(...copies.map(copy => copy.expiresAt))} />
            </li>
          ))}
        </ul>}
        {preview && (preview.kind === 'companion' || ownedInlays.some(([id]) => id === preview.id)) &&
          <CollectionPreviewDialog selection={preview}
            inlayId={preview.kind === 'companion' ? collection.charmInlays[preview.id] : undefined}
            onClose={() => setPreview(null)} />}
      </section>
    </div>
  );
}
