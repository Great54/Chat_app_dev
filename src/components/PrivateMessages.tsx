import { accountServerConfigured, accountToken, serverRequest } from '../utils/accountApi';
import { messagePrefix as MESSAGE_PREFIX } from '../utils/accountData';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Send, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { createId } from '../utils/createId';
import { playMessageSound } from '../utils/sound';
import { loadLocalProfile } from '../utils/localProfiles';
import DuelAvatar from './DuelAvatar';

export type MessageRecipient = { id: string; name: string; photoUrl?: string };

interface PrivateMessage {
  id: string;
  from: MessageRecipient;
  to: MessageRecipient;
  text: string;
  sentAt: number;
  read: boolean;
}



function messageContact(person: MessageRecipient): MessageRecipient {
  return {
    id: person.id,
    name: person.name,
    photoUrl: person.photoUrl?.startsWith('data:') ? undefined : person.photoUrl,
  };
}

function loadMessages(userId: string): PrivateMessage[] {
  return Object.keys(localStorage).flatMap(key => {
    if (!key.startsWith(MESSAGE_PREFIX)) return [];
    try {
      const message: PrivateMessage = JSON.parse(localStorage.getItem(key) ?? 'null');
      return message && (message.from.id === userId || message.to.id === userId) ? [message] : [];
    } catch {
      return [];
    }
  }).sort((a, b) => a.sentAt - b.sentAt);
}

interface Props {
  isOpen: boolean;
  recipient: MessageRecipient | null;
  onSelect: (recipient: MessageRecipient | null) => void;
  onClose: () => void;
}

export default function PrivateMessages({ isOpen, recipient, onSelect, onClose }: Props) {
  const { friends, user, isInteractionBlocked } = useAuth();
  const headingId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState<PrivateMessage[]>(() => accountServerConfigured ? [] : loadMessages(user.id));

  const people = new Map<string, MessageRecipient>();
  const conversations = new Map<string, PrivateMessage[]>();
  for (const friend of friends) {
    if (friend.id !== user.id && !isInteractionBlocked(friend.id)) people.set(friend.id, { id: friend.id, name: friend.displayName, photoUrl: friend.photoUrl });
  }
  for (const message of messages) {
    const other = message.from.id === user.id ? message.to : message.from;
    if (/^(user-[a-z]|friend-)/.test(other.id)) continue;
    if (other.id === user.id || isInteractionBlocked(other.id)) continue;
    people.set(other.id, { ...other, photoUrl: other.photoUrl || people.get(other.id)?.photoUrl });
    const thread = conversations.get(other.id) ?? [];
    thread.push(message);
    conversations.set(other.id, thread);
  }
  const activePerson = recipient && !isInteractionBlocked(recipient.id) && resolvePerson({ ...people.get(recipient.id), ...recipient });
  const activeMessages = activePerson ? conversations.get(activePerson.id) ?? [] : [];

  function resolvePerson(person: MessageRecipient): MessageRecipient {
    if (accountServerConfigured) return person;
    const profile = loadLocalProfile(person.id);
    return { ...person, photoUrl: profile?.photoUrl || person.photoUrl };
  }

  useEffect(() => {
    if (accountServerConfigured) {
      setMessages([]);
      let active = true;
      let busy = false;
      async function poll() {
        if (busy || document.hidden) return;
        busy = true;
        try {
          const rows = await serverRequest<PrivateMessage[]>('private-messages');
          if (active) setMessages(prev => JSON.stringify(prev) === JSON.stringify(rows) ? prev : rows);
        } catch (error) {
          console.warn('Message refresh failed, retrying', error);
        } finally { busy = false; }
      }
      void poll();
      const timer = window.setInterval(poll, isOpen ? 3000 : 15000);
      return () => { active = false; clearInterval(timer); };
    }
    function refresh(event: StorageEvent) {
      if (!event.key || event.key.startsWith(MESSAGE_PREFIX)) setMessages(loadMessages(user.id));
    }
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [user.id, isOpen]);

  useEffect(() => {
    const element = dialog.current;
    if (isOpen && element && !element.open) element.showModal();
  }, [isOpen]);

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
    if (!isOpen || !recipient || isInteractionBlocked(recipient.id)) return;

    const unread = messages.filter(message => message.from.id === recipient.id && message.to.id === user.id && !message.read);
    if (unread.length === 0) return;
    if (accountServerConfigured) {
      const readIds = unread.map(m => m.id);
      void serverRequest('private-messages', { readIds }).then(() =>
        setMessages(prev => prev.map(m => readIds.includes(m.id) ? { ...m, read: true } : m))
      ).catch(() => console.warn('Unable to mark messages read'));
      return;
    }
    for (const message of unread) {
      localStorage.setItem(MESSAGE_PREFIX + message.id, JSON.stringify({ ...message, read: true }));
    }
    setMessages(loadMessages(user.id));
  }, [isOpen, recipient, messages, user.id, isInteractionBlocked]);

  const [sending, setSending] = useState(false);
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!activePerson || activePerson.id === user.id || !text) return;
    if (accountServerConfigured) {
      if (sending) return;
      setSending(true);
      const token = accountToken();
      try {
        const saved = await serverRequest<PrivateMessage>('private-messages', { to: activePerson.id, text }, token);
        if (token !== accountToken()) return;
        setMessages(prev => prev.some(m => m.id === saved.id) ? prev : [...prev, saved]);
        setDraft(prev => prev === draft ? '' : prev);
        playMessageSound();
      } catch {
        window.alert('Could not send this message. Please try again.');
      } finally { setSending(false); }
      return;
    }
    const message: PrivateMessage = {
      id: createId(),
      from: messageContact({ id: user.id, name: user.displayName, photoUrl: user.photoUrl }),
      to: messageContact(activePerson),
      text,
      sentAt: Date.now(),
      read: false,
    };
    localStorage.setItem(MESSAGE_PREFIX + message.id, JSON.stringify(message));
    setMessages(loadMessages(user.id));
    setDraft('');
    playMessageSound();
  }

  const latest = (id: string) => conversations.get(id)?.slice(-1)[0];
  const choices = [...people.values()].sort((a, b) => (latest(b.id)?.sentAt ?? 0) - (latest(a.id)?.sentAt ?? 0));

  if (!isOpen) return null;

  return (
    <dialog ref={dialog} aria-labelledby={headingId}
      onCancel={(event) => { event.preventDefault(); setDraft(''); onClose(); }}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white p-0 text-slate-900 shadow-xl backdrop:bg-black/60">
      <section className="flex max-h-[75dvh] min-h-52 flex-col">
        <header className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
          {recipient && <button type="button" aria-label="Back to private messages"
            onClick={() => { setDraft(''); onSelect(null); }} className="rounded-lg p-1.5 hover:bg-violet-100">
            <ArrowLeft size={18} aria-hidden="true" />
          </button>}
          {activePerson && <DuelAvatar player={activePerson} className="size-8 shrink-0" />}
          <h2 id={headingId} className="min-w-0 flex-1 truncate font-bold">{(activePerson || null)?.name ?? 'Private messages'}</h2>
          <button type="button" aria-label="Close private messages"
            onClick={() => { setDraft(''); onClose(); }} className="rounded-lg p-1.5 hover:bg-violet-100">
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        {activePerson ? (
          <>
            <div ref={log} role="log" aria-label="Private conversation" className="flex h-56 flex-col gap-2 overflow-y-auto p-4">
              {activeMessages.map(message => {
                const isMine = message.from.id === user.id;
                const sender = isMine ? { name: user.displayName, photoUrl: user.photoUrl } : activePerson ?? message.from;
                return (
                  <div key={message.id} className={`flex items-end gap-2 ${isMine ? 'flex-row-reverse' : ''}`}>
                    <DuelAvatar player={sender} className="size-7 shrink-0" />
                    <p className={`max-w-[80%] break-words rounded-xl px-3 py-2 text-sm ${isMine ? 'bg-violet-700 text-white' : 'bg-slate-100 text-slate-800'}`}>
                      {message.text}
                    </p>
                  </div>
                );
              })}
            </div>
            <form onSubmit={send} className="flex shrink-0 gap-2 border-t border-slate-100 p-3">
              <input value={draft} onChange={(event) => setDraft(event.target.value)}
                aria-label="Private message" placeholder="Write a private message…"
                className="min-w-0 flex-1 rounded-xl bg-slate-100 px-3 py-2 text-base" />
              <button type="submit" aria-label="Send private message" disabled={sending || !draft.trim()}
                className="rounded-xl bg-violet-700 px-3 text-white disabled:opacity-40"><Send size={17} aria-hidden="true" /></button>
            </form>
          </>
        ) : (
          <div className="overflow-y-auto p-3">
            {choices.length ? choices.map(contact => {
              const last = latest(contact.id);
              const unread = conversations.get(contact.id)?.some(message => message.to.id === user.id && !message.read);
              return (
                <button key={contact.id} type="button" onClick={() => onSelect(resolvePerson(contact))}
                  className={`mb-1 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-violet-100 ${unread ? 'bg-violet-100' : 'bg-slate-50'}`}>
                  <DuelAvatar player={resolvePerson(contact)} className="size-10 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm ${unread ? 'font-extrabold' : 'font-semibold'}`}>{contact.name}</span>
                    <span className={`block truncate text-xs ${unread ? 'font-bold text-violet-900' : 'text-slate-500'}`}>
                      {last ? `${last.from.id === user.id ? 'You: ' : ''}${last.text}` : 'No messages yet'}
                    </span>
                  </span>
                  {unread && <span className="shrink-0 rounded-full bg-violet-700 px-2 py-1 text-[10px] font-bold text-white">Unread</span>}
                </button>
              );
            }) : <p className="p-3 text-sm text-slate-600">Add a friend or open a member’s profile to start a conversation.</p>}
          </div>
        )}
      </section>
    </dialog>
  );
}
