import {studioIds} from './companionDesigns';
import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { Expand, X } from 'lucide-react';
import { CHARMS, companionPortrait, INLAYS, type CharmId, type InlayId } from '../utils/mysteryShop';

import CollectibleItem from './CollectibleItem';

export function AnimatedCharm({ charmId, inlayId, className = '' }: {
  charmId: CharmId;
  inlayId?: InlayId;
  className?: string;
}) {
  const inlay = inlayId ? INLAYS[inlayId] : undefined;

  return (
    <div aria-hidden="true" className={`charm-scene ${className}`} data-charm={charmId}>
      <img src={companionPortrait(charmId)} alt="" className="companion-portrait absolute inset-0 size-full object-contain" />
      {inlayId && inlay && (
        <span className="charm-orbit">
          <span className="charm-inlay" style={{ color: inlay.color }}>
            <CollectibleItem id={inlayId} className="h-[85%] w-[85%]" />
          </span>
        </span>
      )}
    </div>
  );
}

export default function CharmDisplay({ charmId, inlayId, light = false, compact = false }: { charmId: CharmId; inlayId?: InlayId; light?: boolean; compact?: boolean }) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const charm = CHARMS[charmId];
  const inlay = inlayId ? INLAYS[inlayId] : undefined;

  return (
    <div className={`flex w-full flex-col items-center gap-3 rounded-2xl border px-5 py-4 text-center ${light ? 'bg-violet-50' : 'bg-[#171628]'}`}
      style={{ borderColor: `${charm.color}45` }}>
      <div data-companion={charmId} className={`companion-stage relative isolate grid w-full place-items-center overflow-hidden rounded-2xl ${compact ? 'h-48 max-w-sm sm:h-52' : 'h-64 max-w-lg sm:h-72'}`}>
        <AnimatedCharm charmId={charmId} inlayId={inlayId} className={`relative z-10 translate-y-2 ${compact ? 'size-36 sm:size-40' : 'size-44 sm:size-52'}`} />
        <button type="button" aria-label={`Enlarge ${charm.name}`} onClick={() => setPreviewOpen(true)}
          className="absolute inset-0 z-20 rounded-2xl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white">
          <Expand size={17} aria-hidden="true" className="absolute right-3 top-3 text-white" />
        </button>
      </div>
      {previewOpen && <CollectionPreviewDialog selection={{ kind: 'companion', id: charmId }}
        inlayId={inlayId} onClose={() => setPreviewOpen(false)} />}
      <div className="min-w-0">
        <p className={`text-[10px] font-semibold uppercase tracking-widest ${light ? 'text-slate-600' : 'text-zinc-400'}`}>Featured companion</p>
        <p className="text-xl font-bold leading-tight" style={{ color: light ? '#31215c' : charm.color }}>{charm.name}</p>
        {inlay && <p className="mt-0.5 text-xs" style={{ color: light ? '#5b3f82' : inlay.color }}>{inlay.name} item</p>}
      </div>
    </div>
  );
}

export type CollectionPreview = { kind: 'companion'; id: CharmId } | { kind: 'item'; id: InlayId };

export function CollectionPreviewDialog({ selection, inlayId, onClose }: {
  selection: CollectionPreview;
  inlayId?: InlayId;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [model,setModel]=useState(false);
  const headingId = useId();
  const title = selection.kind === 'companion' ? CHARMS[selection.id].name : INLAYS[selection.id].name;
  const item = inlayId && INLAYS[inlayId];

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby={headingId} onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="collection-preview">
      <div className="collection-preview__layout">
        <header className="flex items-center justify-between gap-3">
          <h2 id={headingId} className="text-xl font-black sm:text-3xl">{title}</h2>
          {selection.kind==='companion' && studioIds.includes(selection.id) && <button type="button" className="rounded-xl bg-white/15 px-3 py-2" onClick={()=>setModel(!model)}>{model?'Artwork':'View 3D'}</button>}
          <button type="button" aria-label="Close enlarged view" onClick={onClose}
            className="grid size-11 shrink-0 place-items-center rounded-full bg-white/15 hover:bg-white/25">
            <X size={22} aria-hidden="true" />
          </button>
        </header>
        <div className="companion-stage relative isolate grid min-h-0 place-items-center overflow-hidden rounded-2xl"
          data-companion={selection.kind === 'companion' ? selection.id : undefined}>
          {model && selection.kind==='companion' ? <Suspense fallback="Loading model…"><ModelViewer id={selection.id}/></Suspense> : selection.kind === 'companion'
            ? <AnimatedCharm charmId={selection.id} inlayId={inlayId} className="collection-preview__art translate-y-[5%]" />
            : <CollectibleItem id={selection.id} className="collection-preview__item drop-shadow-[0_8px_18px_#000a]" />}
        </div>
        {item && <p className="text-center text-sm font-semibold text-amber-100">Highlighted item: {item.name}</p>}
      </div>
    </dialog>
  );
}

const ModelViewer=lazy(()=>import('./ModelViewer'));
