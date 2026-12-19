import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Compass } from 'lucide-react';
import type { TabType } from './TabBar';

const steps = [
  { tab: 'rooms', title: 'Find your people',
    description: 'Browse Rooms by interest. Tap Peek Inside to see who’s there, or Enter Room to join the chat.' },
  { tab: 'gaming', title: 'Play a match',
    description: 'Open Gaming to read the rules and find games like Card Duel and Dice.' },
  { tab: 'leaderboard', title: 'See who’s on top',
    description: 'Check the Leaderboard for rankings. Points come from host-run tournaments.' },
  { tab: 'shop', title: 'Explore the Shop',
    description: 'Try your free daily spin or spend coins on mystery chests to collect companions and items.' },
  { tab: 'profile', title: 'Make your profile yours',
    description: 'Add a photo, cover, and bio. From your collection, highlight a companion and an item for others to see.' },
] satisfies { tab: TabType; title: string; description: string }[];

export default function WelcomeTour({ onNavigate, onClose }: {
  onNavigate: (tab: TabType) => void;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const step = steps[index];
  const lastStep = index === steps.length - 1;

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    heading.current?.focus();
  }, [index]);

  function goTo(next: number) {
    setIndex(next);
    onNavigate(steps[next].tab);
  }

  function dismissTour() {
    // Release the native modal before React removes it from the page.
    dialog.current?.close();
    onClose();
  }

  return (
    <dialog ref={dialog} aria-labelledby={titleId} aria-describedby={descriptionId}
      onCancel={event => { event.preventDefault(); dismissTour(); }}
      className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+5rem)] top-auto m-auto w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-3xl border border-violet-200 bg-white text-slate-900 shadow-2xl backdrop:bg-slate-950/40">
      <div className="h-1.5 bg-gradient-to-r from-violet-500 via-fuchsia-500 to-amber-300"
        role="progressbar" aria-label="Tour progress" aria-valuemin={0} aria-valuenow={index + 1} aria-valuemax={steps.length}
        style={{ width: `${(index + 1) / steps.length * 100}%` }} />
      <div className="space-y-3 p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-sm font-bold text-violet-800">
            <Compass size={18} aria-hidden="true" /> Welcome tour <span>{index + 1}/{steps.length}</span>
          </span>
          <button type="button" onClick={dismissTour} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-slate-600 hover:bg-slate-100">
            Skip tour
          </button>
        </div>
        <h2 id={titleId} ref={heading} tabIndex={-1} className="text-2xl font-black tracking-tight text-violet-950 focus:outline-none">{step.title}</h2>
        <p id={descriptionId} className="text-sm leading-relaxed text-slate-700">{step.description}</p>
        <div className="flex justify-between gap-2 pt-2">
          {index > 0 && <button type="button" onClick={() => goTo(index - 1)}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-bold text-violet-900 hover:bg-violet-50">
            <ArrowLeft size={16} aria-hidden="true" /> Back
          </button>}
          <button type="button" onClick={lastStep ? dismissTour : () => goTo(index + 1)}
            className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-xl bg-violet-700 px-4 text-sm font-bold text-white hover:bg-violet-800">
            {lastStep ? 'Finish tour' : 'Next'} {!lastStep && <ArrowRight size={16} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </dialog>
  );
}
