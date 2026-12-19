import { accountServerConfigured } from '../utils/accountApi';
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { Coins, Sparkles } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { localSpinDay, SPIN_PRIZES, spinsRemaining } from '../utils/dailySpin';
import { loadLocalProfile } from '../utils/localProfiles';
import { playWinSound } from '../utils/sound';

const wheelColors = ['#f9dc91', '#e0d2ff', '#f8cbd7', '#bfebdf', '#f9d1ad', '#cbdafa', '#eed4f1', '#c9ebe9'];
const wheelGradient = `conic-gradient(from -22.5deg, ${wheelColors.map((color, index) => `${color} ${index * 45}deg ${(index + 1) * 45}deg`).join(', ')})`;

function spinDay(now = new Date()) {
  return accountServerConfigured
    ? [now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate()].join('-')
    : localSpinDay(now);
}

export default function DailyLuckySpin() {
  const { user, claimDailySpin } = useAuth();
  const popup = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const [day, setDay] = useState(spinDay);
  const [spin, setSpin] = useState<{ prize: number; sequence: number } | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [storageRevision, setStorageRevision] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  const spinning = spin !== null && !revealed;
  const persisted = storageRevision ? loadLocalProfile(user.id) : undefined;
  const available = spinsRemaining(persisted?.dailySpin ?? user.dailySpin, day);

  useEffect(() => {
    let midnightTimer: number;
    function refreshDay() {
      window.clearTimeout(midnightTimer);
      const now = new Date();
      setDay(spinDay(now));
      const midnight = accountServerConfigured
        ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
        : new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      midnightTimer = window.setTimeout(refreshDay, midnight.getTime() - now.getTime() + 50);
    }
    function refreshUsage(event: StorageEvent) {
      if (event.key === `genc_profile:${user.id}`) setStorageRevision((revision) => revision + 1);
    }
    refreshDay();
    document.addEventListener('visibilitychange', refreshDay);
    window.addEventListener('storage', refreshUsage);
    return () => {
      window.clearTimeout(midnightTimer);
      document.removeEventListener('visibilitychange', refreshDay);
      window.removeEventListener('storage', refreshUsage);
    };
  }, [user.id]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function spinWheel() {
    if (spinning || requesting || !available) return;
    popup.current?.showModal();
    setSpin(null);
    setRevealed(false);
    setRequesting(true);
    setError('');
    let prize;
    try {
      prize = await claimDailySpin();
    } catch (error) {
      popup.current?.close();
      setError(error instanceof Error ? error.message : 'Could not spin the wheel.');
      return;
    } finally {
      setRequesting(false);
    }
    if (prize === null) {
      popup.current?.close();
      setStorageRevision((revision) => revision + 1);
      return;
    }
    setRevealed(false);
    setSpin((previous) => ({ prize, sequence: (previous?.sequence ?? 0) + 1 }));
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    timer.current = window.setTimeout(() => {
      setRevealed(true);
      playWinSound();
    }, reduceMotion ? 0 : 5750);
  }

  const prizeIndex = SPIN_PRIZES.findIndex((prize) => prize === spin?.prize);

  function wheel(expanded: boolean) {
    return (
      <div className="relative mx-auto w-fit pt-2" style={{ scale: expanded ? "var(--spin-scale)" : undefined }} aria-hidden="true">
        <span className="absolute left-1/2 top-0 z-10 -translate-x-1/2 text-lg text-violet-900">▼</span>
        <div key={expanded ? spin?.sequence ?? 0 : 0}
          className={`relative h-36 w-36 rounded-full border-4 border-white shadow-[0_4px_18px_#58308c40] ${expanded && spin ? 'daily-prize-wheel' : ''}`}
          style={{ background: wheelGradient, '--wheel-turn': `${prizeIndex < 0 ? 0 : 1080 - prizeIndex * 45}deg` } as CSSProperties}>
          {SPIN_PRIZES.map((prize, index) => (
            <span key={prize} className="absolute left-1/2 top-1/2 text-[11px] font-black text-violet-950"
              style={{ transform: `translate(-50%, -50%) rotate(${index * 45}deg) translateY(-46px) rotate(${index * -45}deg)` }}>
              {prize}
            </span>
          ))}
          <span className="absolute left-1/2 top-1/2 grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-amber-300 bg-white text-amber-700 shadow-sm">
            <Coins size={18} />
          </span>
        </div>
      </div>
    );
  }

  return (
    <section aria-labelledby={headingId}
      className="grid items-center gap-5 rounded-3xl border border-violet-100 bg-[radial-gradient(ellipse_at_bottom_right,#eae2ff,transparent_65%),linear-gradient(135deg,#fffdf8,#f8f5ff)] p-5 text-slate-900 shadow-lg sm:grid-cols-[1fr_auto] sm:p-7">
      <div className="min-w-0 space-y-3">
        <h2 id={headingId} className="flex items-center gap-2 text-2xl font-black tracking-tight text-violet-950">
          <Sparkles aria-hidden="true" size={22} className="text-violet-700" /> Daily Lucky Spin
        </h2>
        <p className="text-sm text-slate-700">Win <strong>10–250 coins</strong> every spin. One free spin every day.</p>
        <button type="button" onClick={spinWheel} disabled={spinning || requesting || available === 0}
          className="rounded-xl bg-violet-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-violet-800 disabled:cursor-default disabled:bg-violet-100 disabled:text-violet-800">
          {spinning || requesting ? 'Spinning…' : available ? 'Spin for free' : 'Come back tomorrow for more spins'}
        </button>
        <p role="status" className="min-h-5 text-sm font-bold text-emerald-800">
          {error || (revealed && spin ? `You won ${spin.prize} coins!` : '')}
        </p>
        <p className="text-xs text-slate-600">Free spins reset at {accountServerConfigured ? 'midnight UTC' : 'local midnight'}.</p>
      </div>

      <button type="button" aria-label="Spin the lucky wheel" onClick={spinWheel}
        disabled={spinning || requesting || !available} className="mx-auto rounded-full">
        {wheel(false)}
      </button>
      <dialog ref={popup} aria-label="Daily Lucky Spin" onCancel={event => {
        if (!revealed) event.preventDefault();
      }} className="spin-stage m-auto w-[94vw] max-w-md rounded-[2rem] bg-gradient-to-b from-violet-100 via-white to-amber-50 p-6 text-center text-violet-950 shadow-2xl backdrop:bg-slate-950/60">
        {revealed && spin ? <div role="status" className="motion-safe:animate-fadeIn py-5">
          <Coins className="mx-auto mb-4 rounded-full bg-amber-200 p-4 text-amber-700 shadow-lg" size={88} />
          <h3 className="text-3xl font-black">Congratulations!</h3>
          <p className="my-4 text-xl font-bold">You won {spin.prize} coins!</p>
          <button type="button" className="rounded-xl bg-violet-700 px-8 py-3 font-bold text-white" onClick={() => popup.current?.close()}>Done</button>
        </div> : <>
          <h3 className="text-2xl font-black">Daily Lucky Spin</h3>
          <div className="grid h-[min(82vw,23rem)] place-items-center">{wheel(true)}</div>
          <p role="status" className="font-bold">{requesting ? 'Getting ready…' : 'Spinning…'}</p>
        </>}
      </dialog>
    </section>
  );
}
