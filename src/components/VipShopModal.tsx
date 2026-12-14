import { MEMBERSHIP_NAMES } from '../utils/membershipNames';
import { Crown, Diamond, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export default function VipShopModal({ isOpen, onClose }: Props) {
  const { user, customizeAura } = useAuth();
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-900/50 p-4 backdrop-blur-sm">
      <section role="dialog" aria-modal="true" aria-label="Memberships"
        className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-3xl border border-violet-100 bg-white p-5 text-slate-900 shadow-2xl sm:p-7">
        <header className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-2xl font-black text-violet-950"><Crown className="text-amber-700" /> Memberships</h2>
          <button type="button" onClick={onClose} aria-label="Close Memberships" className="rounded-lg p-2 text-slate-700 hover:bg-slate-100"><X size={20} /></button>
        </header>
        <p className="mt-2 text-sm text-slate-700">Stay tuned for Vibez Pass and Vibez Premium.</p>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {(['pro', 'elite'] as const).map((tier) => (
            <article key={tier} className={`space-y-3 rounded-2xl border p-4 ${tier === 'pro' ? 'border-amber-200 bg-amber-50' : 'border-violet-200 bg-violet-50'}`}>
              <h3 className="flex items-center gap-2 font-black">{tier === 'pro' ? <Crown size={18} /> : <Diamond size={18} />} {MEMBERSHIP_NAMES[tier]}</h3>
              <p className="text-sm font-semibold text-slate-700">Coming soon</p>
            </article>
          ))}
        </div>

        {user.vipTier && <fieldset className="mt-5 flex flex-wrap gap-2 rounded-xl border border-slate-200 p-3">
          <legend className="px-1 text-sm font-bold text-violet-950">Avatar aura</legend>
          {(['glow', 'sparkle', 'frame', 'smoke'] as const).map((aura) => (
            <button key={aura} type="button" aria-pressed={user.auraType === aura}
              onClick={() => customizeAura(aura, user.auraColor || '#a78bfa')}
              className="rounded-lg bg-violet-50 px-2 py-1 text-xs font-semibold capitalize text-violet-900 aria-pressed:bg-violet-200">{aura}</button>
          ))}
          <input aria-label="Aura color" type="color" value={user.auraColor || '#a78bfa'}
            onChange={(event) => customizeAura(user.auraType || 'glow', event.target.value)} />
        </fieldset>}
      </section>
    </div>
  );
}
