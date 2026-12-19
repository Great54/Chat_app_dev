import { useEffect, useId, useRef, type PointerEvent } from 'react';
import { Coins, X } from 'lucide-react';
import CollectibleItem from './CollectibleItem';
import { CHARMS, companionPortrait, INLAYS, type BoxReward, type ScratchPack } from '../utils/mysteryShop';

const CARD_WIDTH = 240;
const CARD_HEIGHT = 300;
const COVERAGE_COLUMNS = 6;
const COVERAGE_ROWS = 8;
const BRUSH = 38;

function ScratchCard({ reward, index, revealed, reveal }: {
  reward: BoxReward;
  index: number;
  revealed: boolean;
  reveal: () => void;
}) {
  const coating = useRef<HTMLCanvasElement>(null);
  const cells = useRef(new Set<number>());
  const lastPoint = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (revealed) return;
    const context = coating.current?.getContext('2d');
    if (!context) return;
    const foil = context.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
    const tint = ['#512693', '#076e76', '#9d3c61'][index % 3];
    foil.addColorStop(0, '#161537');
    foil.addColorStop(.28, tint);
    foil.addColorStop(.52, '#b4a9fa');
    foil.addColorStop(.74, tint);
    foil.addColorStop(1, '#181337');
    context.fillStyle = foil;
    context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
    context.strokeStyle = '#ffe1a6';
    context.lineWidth = 5;
    context.strokeRect(9, 9, CARD_WIDTH - 18, CARD_HEIGHT - 18);
    context.strokeStyle = '#ffffff15';
    context.lineWidth = 2;
    for (let x = -CARD_HEIGHT; x < CARD_WIDTH; x += 23) {
      context.beginPath();
      context.moveTo(x, 0);
      context.lineTo(x + CARD_HEIGHT, CARD_HEIGHT);
      context.stroke();
    }
    context.textAlign = 'center';
    context.fillStyle = '#fff';
    context.font = 'bold 18px sans-serif';
    context.fillText('✦   V I B E Z   ✦', 120, 43);
    context.fillText('Scratch here', 120, 263);
    const art = new Image();
    art.onload = () => {
      if (cells.current.size || !coating.current) return;
      context.save();
      context.shadowColor = '#12052dcc';
      context.shadowBlur = 15;
      context.shadowOffsetY = 10;
      context.drawImage(art, 30, 55, 180, 180);
      context.restore();
    };
    art.src = ['/shop/tidal.png', '/shop/solar.png', '/shop/orchid.png'][index % 3];
    return () => { art.onload = null; };
  }, [revealed, index]);

  function scratch(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget;
    const context = canvas.getContext('2d');
    if (!context || !canvas.hasPointerCapture(event.pointerId)) return;
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * CARD_WIDTH / rect.width;
    const y = (event.clientY - rect.top) * CARD_HEIGHT / rect.height;
    const previous = lastPoint.current ?? { x: x - 0.1, y };
    context.globalCompositeOperation = 'destination-out';
    context.lineWidth = BRUSH * 2;
    context.lineCap = 'round';
    context.beginPath();
    context.moveTo(previous.x, previous.y);
    context.lineTo(x, y);
    context.stroke();
    lastPoint.current = { x, y };

    const steps = Math.max(1, Math.ceil(Math.hypot(x - previous.x, y - previous.y) / 18));
    for (let step = 0; step <= steps; step += 1) {
      const sampleX = previous.x + (x - previous.x) * step / steps;
      const sampleY = previous.y + (y - previous.y) * step / steps;
      for (let cell = 0; cell < COVERAGE_COLUMNS * COVERAGE_ROWS; cell += 1) {
        const centerX = (cell % COVERAGE_COLUMNS + 0.5) * CARD_WIDTH / COVERAGE_COLUMNS;
        const centerY = (Math.floor(cell / COVERAGE_COLUMNS) + 0.5) * CARD_HEIGHT / COVERAGE_ROWS;
        if (Math.hypot(centerX - sampleX, centerY - sampleY) < BRUSH) cells.current.add(cell);
      }
    }
    if (cells.current.size >= 20) reveal();
  }

  const label = reward.kind === 'coins' ? `${reward.amount} coins`
    : reward.kind === 'charm' ? CHARMS[reward.id].name : INLAYS[reward.id].name;

  return (
    <li className="scratch-portrait min-w-0 overflow-hidden rounded-2xl border-2 border-amber-200 bg-white shadow-[0_5px_0_#7653a6,0_10px_18px_#39226638]">
      <div className="relative aspect-[4/5] w-full overflow-hidden bg-[radial-gradient(ellipse_at_center,#fff,#eee7fd)]">
        <div aria-hidden={!revealed} aria-live={revealed ? 'polite' : undefined} className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-1.5 py-1 text-center">
          {reward.kind === 'charm'
            ? <img src={companionPortrait(reward.id)} alt="" className="min-h-0 w-2/3 flex-1 object-contain" />
            : reward.kind === 'item' ? <CollectibleItem id={reward.id} className="aspect-square max-h-[56%] w-1/2" /> : <Coins size={32} className="shrink-0 text-amber-700" />}
          <strong className="break-words text-xs leading-tight text-violet-950 sm:text-sm">{label}</strong>
          <span className="text-[10px] leading-tight text-slate-700">{reward.kind === 'coins' ? reward.duplicate ? `Duplicate ${reward.duplicate} exchanged` : 'Coin reward' : reward.kind === 'charm' ? 'Companion' : 'Item'}</span>
        </div>
        {!revealed && <canvas ref={coating} width={CARD_WIDTH} height={CARD_HEIGHT} aria-hidden="true"
          className="absolute inset-0 h-full w-full touch-none cursor-crosshair"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            lastPoint.current = null;
            event.currentTarget.setPointerCapture(event.pointerId);
            scratch(event);
          }}
          onPointerMove={scratch}
          onLostPointerCapture={() => { lastPoint.current = null; }} />}
      </div>
      {!revealed && <button type="button" onClick={reveal} aria-label={`Reveal reward card ${index + 1} without scratching`}
        className="w-full px-2 py-2 text-xs font-semibold bg-violet-50 text-violet-900 hover:bg-violet-100">Reveal card {index + 1}</button>}
      {revealed && <p role="status" className="px-2 py-2 text-center text-xs font-semibold text-emerald-800">{label} collected</p>}
    </li>
  );
}

export default function MysteryScratchDialog({ pack, onReveal, onClose }: {
  pack: ScratchPack;
  onReveal: (index: number) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const done = pack.revealed.length === pack.rewards.length;
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby={heading}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="m-auto max-h-[92dvh] w-[calc(100%-1rem)] max-w-md overflow-y-auto rounded-2xl border border-violet-200 bg-white p-3 text-slate-900 shadow-2xl backdrop:bg-slate-900/55 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id={heading} className="text-2xl font-black text-violet-950">{pack.boxName}</h2>
          <p className="mt-1 text-sm text-slate-700">{done ? 'All rewards collected.' : `Scratch each card to reveal your rewards. ${pack.revealed.length} of ${pack.rewards.length} revealed.`}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close scratch cards" className="rounded-lg p-2 hover:bg-violet-50"><X size={20} /></button>
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-3">
        {pack.rewards.map((reward, index) => <ScratchCard key={index} reward={reward} index={index} revealed={pack.revealed.includes(index)} reveal={() => onReveal(index)} />)}
      </ul>
      {done && <button type="button" onClick={onClose} className="mt-3 rounded-xl bg-violet-700 px-4 py-2 text-sm font-bold text-white">Done</button>}
    </dialog>
  );
}
