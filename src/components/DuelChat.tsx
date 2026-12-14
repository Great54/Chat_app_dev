import { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send } from 'lucide-react';
import DuelAvatar, { type DuelPlayer } from './DuelAvatar';

const REACTIONS = [
  { emoji: '👏', name: 'Clap' },
  { emoji: '🔥', name: 'Fire' },
  { emoji: '😮', name: 'Surprised' },
  { emoji: '😂', name: 'Laugh' },
  { emoji: '🤝', name: 'Handshake' },
];

export default function DuelChat({ player, opponent, onReaction }: {
  player: DuelPlayer;
  opponent: DuelPlayer;
  onReaction: (emoji: string, sender: DuelPlayer) => void;
}) {
  const [speaker, setSpeaker] = useState<'player' | 'opponent'>('player');
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState<{ id: number; sender: DuelPlayer; content: string; reaction: boolean }[]>([]);
  const log = useRef<HTMLDivElement>(null);
  const nextId = useRef(0);

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages]);

  function addMessage(content: string, reaction = false) {
    const value = content.trim();
    if (!value) return;
    const message = { id: nextId.current++, sender: speaker === 'player' ? player : opponent, content: value, reaction };
    setMessages((previous) => [...previous.slice(-99), message]);
    if (reaction) onReaction(value, message.sender);
  }

  return (
    <aside aria-label="Table chat" className="duel-chat-panel min-w-0 space-y-3 rounded-3xl border border-emerald-200/20 p-4 text-left">
      <h3 className="flex items-center gap-2 font-serif text-xl font-bold text-emerald-100"><MessageCircle size={16} aria-hidden="true" /> Table chat</h3>
      <div ref={log} role="log" aria-label="Table messages" aria-live="polite" tabIndex={0}
        className="h-24 space-y-2 overflow-y-auto rounded-xl border border-white/10 bg-black/15 p-2 text-xs sm:h-32">
        {!messages.length && <p className="text-emerald-100/75">Send a message or reaction during the duel.</p>}
        {messages.map(({ id, sender, content, reaction }) => (
          <div key={id} className="duel-chat-message flex items-start gap-2 rounded-xl bg-white/5 px-2 py-1.5">
            <DuelAvatar player={sender} className="h-7 w-7 text-[9px]" />
            <p className="min-w-0 break-words">
              <span className="block font-bold text-emerald-200">{sender.name}</span>
              <span className={reaction ? 'text-lg leading-none' : 'text-white'}>{content}</span>
            </p>
          </div>

        ))}
      </div>
      <label className="flex items-center gap-2 text-xs font-semibold text-emerald-100">
        <DuelAvatar player={speaker === 'player' ? player : opponent} className="h-7 w-7 text-[9px]" />
        Send as
        <select value={speaker} onChange={(event) => setSpeaker(event.target.value === 'opponent' ? 'opponent' : 'player')}
          className="min-w-0 max-w-full rounded-lg border border-white/10 bg-[#15332b] p-1 text-white">
          <option value="player">{player.name}</option><option value="opponent">{opponent.name}</option>
        </select>
      </label>
      <div aria-label="Quick reactions" className="flex flex-wrap gap-1">
        {REACTIONS.map(({ emoji, name }) => (
          <button type="button" key={name} onClick={() => addMessage(emoji, true)} aria-label={`Send ${name} reaction`}
            className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-base hover:bg-white/15">{emoji}</button>
        ))}
      </div>
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); addMessage(draft); setDraft(''); }}>
        <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={240}
          aria-label="Table message" placeholder="Type a message" className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#15332b] px-2 py-2 text-xs text-white placeholder:text-emerald-100/65" />
        <button type="submit" aria-label="Send message" disabled={!draft.trim()} className="rounded-lg bg-emerald-700 p-2 text-white hover:bg-emerald-600 disabled:opacity-40">
          <Send size={16} aria-hidden="true" />
        </button>
      </form>
    </aside>
  );
}
