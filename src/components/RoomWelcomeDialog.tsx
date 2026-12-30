import { useEffect, useId, useRef } from 'react';
import { ArrowRight, X } from 'lucide-react';
import type { Room } from '../types';

const ROOM_EMOJI: Record<string, string> = {
  'room-world': '🌍',
  'room-games': '🎮',
  'room-bts': '💜',
  'room-hp': '🪄',
};

interface Props {
  room: Room;
  onEnter: () => void;
  onClose: () => void;
}

export default function RoomWelcomeDialog({ room, onEnter, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby={titleId} aria-describedby={descriptionId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm overflow-hidden rounded-[2rem] border border-violet-100 bg-white p-0 text-violet-950 shadow-2xl backdrop:bg-slate-950/65 backdrop:backdrop-blur-sm">
      <div className="relative max-h-[85dvh] overflow-y-auto bg-gradient-to-br from-violet-100 via-white to-rose-50 p-6 text-center sm:p-8">
        <button type="button" onClick={onClose} aria-label="Close room welcome"
          className="absolute right-3 top-3 grid size-9 place-items-center rounded-full bg-white/80 hover:bg-white">
          <X size={18} aria-hidden="true" />
        </button>
        <span aria-hidden="true" className="mx-auto mb-4 grid size-16 place-items-center rounded-3xl bg-white text-4xl shadow-md shadow-violet-200">
          {room.flag ?? ROOM_EMOJI[room.id] ?? '✨'}
        </span>
        <h2 id={titleId} className="font-serif text-3xl font-bold leading-tight tracking-tight">Welcome to {room.roomName}!</h2>
        <p id={descriptionId} className="mx-auto mt-3 max-w-xs text-sm leading-relaxed text-slate-700">{room.roomDescription}</p>
        <button type="button" onClick={onEnter}
          className="mt-6 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-700 px-4 py-2.5 text-sm font-bold text-white shadow-md shadow-violet-200 hover:bg-violet-800">
          Enter Room <ArrowRight size={17} aria-hidden="true" />
        </button>
      </div>
    </dialog>
  );
}
