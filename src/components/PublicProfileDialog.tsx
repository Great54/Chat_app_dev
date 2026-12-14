import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Maximize2 } from 'lucide-react';
import type { User } from '../types';
import type { CharmId, InlayId } from '../utils/mysteryShop';
import { DEFAULT_PROFILE_COVER, getProfileCover } from '../utils/profileCovers';
import CharmDisplay from './CharmDisplay';

export type PublicProfileDetails = Pick<User, 'displayName' | 'username' | 'photoUrl'>
  & Partial<Pick<User, 'bio' | 'coverUrl'>>;

interface PublicProfileDialogProps {
  profile: PublicProfileDetails;
  featuredCharm?: CharmId;
  equippedInlay?: InlayId;
  charmAction?: ReactNode;
  stats?: ReactNode;
  actions?: ReactNode;
  feedback?: string | null;
  onClose: () => void;
}

export default function PublicProfileDialog({ profile, featuredCharm, equippedInlay, charmAction, stats, actions, feedback, onClose }: PublicProfileDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const [imageView, setImageView] = useState<'photo' | 'cover' | null>(null);
  const imageTrigger = useRef<'photo' | 'cover' | null>(null);
  const imageBack = useRef<HTMLButtonElement | null>(null);
  const photo = profile.photoUrl.replace(/^\/public\//, '/');
  const cover = getProfileCover(profile.coverUrl);
  const imageTitle = imageView === 'photo' ? 'Profile photo' : 'Cover image';

  function goBack() {
    if (imageView) setImageView(null);
    else onClose();
  }

  useEffect(() => {
    if (imageView) imageBack.current?.focus();
    else if (imageTrigger.current) dialogRef.current?.querySelector<HTMLButtonElement>(`[data-image="${imageTrigger.current}"]`)?.focus();
  }, [imageView]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      onCancel={(event) => { event.preventDefault(); goBack(); }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto overscroll-contain rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl backdrop:bg-slate-900/45 backdrop:backdrop-blur-sm"
    >
      {imageView ? (
        <section className="space-y-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" ref={imageBack} onClick={goBack} className="inline-flex items-center gap-2 rounded-lg bg-violet-50 px-3 py-2 text-sm font-semibold text-violet-900 hover:bg-violet-100">
              <ArrowLeft aria-hidden="true" size={16} /> Back to profile
            </button>
            <h2 id={headingId} className="text-lg font-bold">{imageTitle}</h2>
          </div>
          <img src={imageView === 'photo' ? photo : cover} alt={`${profile.displayName}’s ${imageTitle.toLowerCase()}`}
            className="mx-auto max-h-[70dvh] w-full rounded-2xl bg-slate-50 object-contain" />
        </section>
      ) : (
        <>
          <header className="relative bg-white">
            <button type="button" data-image="cover"
              onClick={() => { imageTrigger.current = 'cover'; setImageView('cover'); }}
              aria-label="Enlarge cover image" className="relative block h-40 w-full cursor-zoom-in sm:h-52">
              <img src={cover} alt={cover === DEFAULT_PROFILE_COVER ? 'New to GenC Vibez. Hope to have fun!' : ''} className="h-full w-full bg-violet-50 object-cover" />
              <span className="absolute right-3 top-3 rounded-lg bg-white/95 p-2 text-violet-900 shadow-sm">
                <Maximize2 aria-hidden="true" size={16} />
              </span>
            </button>
            <button type="button" onClick={goBack} className="absolute left-3 top-3 inline-flex items-center gap-2 rounded-lg bg-white/95 px-3 py-2 text-sm font-semibold text-slate-900 shadow-sm hover:bg-white">
              <ArrowLeft aria-hidden="true" size={16} /> Back
            </button>
            <div className="relative -mt-9 flex flex-wrap items-end gap-4 px-5 sm:px-7">
              <button type="button" data-image="photo"
                onClick={() => { imageTrigger.current = 'photo'; setImageView('photo'); }}
                aria-label="Enlarge profile photo" className="relative h-24 w-24 shrink-0 cursor-zoom-in rounded-2xl border-4 border-white bg-violet-100 shadow-md">
                <img src={photo} alt="" className="h-full w-full rounded-xl object-cover" />
                <span className="absolute bottom-1 right-1 rounded-md bg-white/95 p-1 text-violet-900">
                  <Maximize2 aria-hidden="true" size={13} />
                </span>
              </button>
              <div className="min-w-0 pb-1 pt-8">
                <h2 id={headingId} className="break-words text-2xl font-black sm:text-3xl">{profile.displayName}</h2>
                <p className="break-all text-sm text-violet-800">@{profile.username}</p>
              </div>
            </div>
          </header>

          <div className="space-y-4 p-5 sm:p-7">
            {stats}
            {featuredCharm && <div>
              <CharmDisplay charmId={featuredCharm} inlayId={equippedInlay} light compact />
              {charmAction}
            </div>}

            <section aria-label="Bio" className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">{profile.bio?.trim() || 'No bio yet.'}</p>
            </section>
            {actions}
            {feedback && <p role="status" className="text-xs font-semibold text-violet-900">{feedback}</p>}
          </div>
        </>
      )}
    </dialog>
  );
}
