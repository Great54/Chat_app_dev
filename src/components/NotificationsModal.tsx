import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { ArrowLeft, CheckCheck, Gift, Trophy, Sparkles, Heart, UserPlus, MessageSquare } from 'lucide-react';

interface NotificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function NotificationsModal({ isOpen, onClose }: NotificationsModalProps) {
  const { notifications, markNotificationsAsRead } = useAuth();
  const [filter, setFilter] = useState<'all' | 'likes' | 'friends'>('all');

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const panel = dialog.current;
    if (!isOpen || !panel) return;
    panel.showModal();
    return () => panel.close();
  }, [isOpen]);

  if (!isOpen) return null;

  const filtered = notifications.filter((n) => {
    if (filter === 'likes') return n.type === 'profile_like' || n.type === 'post_like';
    if (filter === 'friends') return n.type === 'friend_add' || n.type === 'friend';
    return true;
  });

  return (
    <dialog ref={dialog} aria-labelledby="notifications-title" onCancel={onClose}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-[#120e24] p-0 text-white shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm">
      <div className="flex max-h-[85dvh] flex-col overflow-hidden">
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
          <button type="button" onClick={onClose} className="flex min-h-11 items-center gap-1 rounded-xl bg-violet-500/20 px-3 text-sm font-bold text-violet-100 hover:bg-violet-500/40">
            <ArrowLeft size={18} aria-hidden="true" /> Back
          </button>
          <h3 id="notifications-title" className="text-base font-extrabold">Notifications</h3>
          <button type="button" onClick={markNotificationsAsRead} aria-label="Mark all read"
            className="flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg text-xs font-semibold text-purple-300 hover:text-white">
            <CheckCheck size={18} aria-hidden="true" />
            <span className="hidden sm:inline">Mark all read</span>
          </button>
        </header>

        {/* Filter Tabs */}
        <div className="shrink-0 px-3 py-2 border-b border-white/5 flex flex-wrap gap-2 bg-zinc-950/40 text-xs">
          <button
            onClick={() => setFilter('all')}
            className={`px-3 py-1 rounded-lg font-bold transition-all ${
              filter === 'all' ? 'bg-purple-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            All
          </button>
          <button
            onClick={() => setFilter('likes')}
            className={`px-3 py-1 rounded-lg font-bold flex items-center gap-1 transition-all ${
              filter === 'likes' ? 'bg-pink-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Heart className="w-3 h-3 fill-pink-400 text-pink-400" />
            <span>Profile Likes</span>
          </button>
          <button
            onClick={() => setFilter('friends')}
            className={`px-3 py-1 rounded-lg font-bold flex items-center gap-1 transition-all ${
              filter === 'friends' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <UserPlus className="w-3 h-3 text-indigo-300" />
            <span>Friend Adds</span>
          </button>
        </div>

        {/* List */}
        <div className="min-h-0 p-4 overflow-y-auto overscroll-contain space-y-2.5">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-zinc-500 text-xs">
              No notifications in this tab.
            </div>
          ) : (
            filtered.map((notif) => {
              const isProfileLike = notif.type === 'profile_like';
              const isFriendAdd = notif.type === 'friend_add';

              return (
                <div
                  key={notif.id}
                  className={`p-3 rounded-xl border transition-all ${
                    notif.read
                      ? 'bg-zinc-900/40 border-white/5 opacity-80'
                      : isProfileLike
                      ? 'bg-pink-950/30 border-pink-500/40 shadow-sm shadow-pink-500/10'
                      : isFriendAdd
                      ? 'bg-indigo-950/30 border-indigo-500/40 shadow-sm shadow-indigo-500/10'
                      : 'bg-purple-950/30 border-purple-500/30 shadow-sm shadow-purple-500/10'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {/* Actor Photo or Icon */}
                    {notif.actorPhoto ? (
                      <div className="relative shrink-0 mt-0.5">
                        <div className="w-10 h-10 rounded-xl overflow-hidden bg-zinc-800 border border-white/10">
                          <img src={notif.actorPhoto} alt={notif.actorName || 'User'} className="w-full h-full object-cover" />
                        </div>
                        <div
                          className={`absolute -bottom-1 -right-1 p-0.5 rounded-full border border-black ${
                            isProfileLike
                              ? 'bg-pink-500 text-white'
                              : isFriendAdd
                              ? 'bg-indigo-500 text-white'
                              : 'bg-purple-500 text-white'
                          }`}
                        >
                          {isProfileLike ? (
                            <Heart className="w-2.5 h-2.5 fill-current" />
                          ) : isFriendAdd ? (
                            <UserPlus className="w-2.5 h-2.5" />
                          ) : (
                            <Sparkles className="w-2.5 h-2.5" />
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="p-2 rounded-lg bg-purple-500/20 text-purple-300 shrink-0 mt-0.5">
                        {notif.type === 'gift' ? (
                          <Gift className="w-4 h-4 text-pink-400" />
                        ) : notif.type === 'tournament' ? (
                          <Trophy className="w-4 h-4 text-amber-400" />
                        ) : (
                          <Sparkles className="w-4 h-4 text-purple-400" />
                        )}
                      </div>
                    )}

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-extrabold text-xs text-white truncate">{notif.title}</h4>
                        <span className="text-[10px] text-zinc-500 shrink-0">{notif.time}</span>
                      </div>
                      <p className="text-xs text-zinc-300 mt-1 leading-relaxed">{notif.message}</p>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </dialog>
  );
}
