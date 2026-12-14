import { useState } from 'react';
import { Gift } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { CHARMS, INLAYS, type CharmId, type InlayId } from '../utils/mysteryShop';

export default function GiveCharmItem({ recipientId, charmId }: { recipientId: string; charmId: CharmId }) {
  const { user, giftCharmItem } = useAuth();
  const owned = user.collection?.inlays.map(copy => copy.itemId) ?? [];
  const choices = [...new Set(owned)];
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<InlayId>();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');

  async function send() {
    if (!selection || pending || !choices.includes(selection)) return;
    setPending(true);
    const issue = await giftCharmItem(recipientId, charmId, selection);
    setPending(false);
    setMessage(issue ?? `${INLAYS[selection].name} sent to ${CHARMS[charmId].name}.`);
    if (!issue) {
      setSelection(undefined);
      setOpen(false);
    }
  }

  return (
    <div className="mt-3 space-y-2 text-left">
      <button type="button" aria-expanded={open} onClick={() => { setMessage(''); setOpen((current) => !current); }}
        className="inline-flex items-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-sm font-bold text-violet-900 hover:bg-violet-100">
        <Gift aria-hidden="true" size={17} /> Give an item to {CHARMS[charmId].name}
      </button>
      {open && (choices.length ? (
        <form onSubmit={(event) => { event.preventDefault(); void send(); }}
          className="flex flex-wrap items-end gap-2 rounded-xl border border-violet-200 bg-white p-3">
          <label className="flex-1 text-xs font-semibold text-slate-700">
            Item to give
            <select required value={selection ?? ''} onChange={(event) => setSelection(choices.find((id) => id === event.target.value))}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-900">
              <option value="">Choose an owned item</option>
              {choices.map((id) => <option key={id} value={id}>{INLAYS[id].name} ({owned.filter((item) => item === id).length})</option>)}
            </select>
          </label>
          <button type="submit" disabled={pending || !selection || !choices.includes(selection)}
            className="rounded-lg bg-violet-700 px-3 py-2 text-sm font-bold text-white disabled:opacity-50">{pending ? 'Sending…' : 'Send item'}</button>
          <p className="basis-full text-xs text-slate-600">The item keeps its original expiration when sent.</p>
        </form>
      ) : <p className="text-sm text-slate-600">Collect an item from a mystery box to give it away.</p>)}
      {message && <p role="status" className="text-sm font-semibold text-violet-950">{message}</p>}
    </div>
  );
}
