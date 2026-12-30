import { usePublicEquipment } from '../utils/accountData';
import { accountServerConfigured } from '../utils/accountApi';
import { serverRequest } from '../utils/accountApi';
import React, { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { X, Ban, Flag, MessageSquare, ContactRound } from 'lucide-react';
import GiveCharmItem from './GiveCharmItem';
import ProfileStats from './ProfileStats';
import PublicProfileDialog, { type PublicProfileDetails } from './PublicProfileDialog';
import { watchItemExpiry } from '../utils/watchItemExpiry';
import { loadLocalProfile } from '../utils/localProfiles';

interface ProfilePopupModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetUser: (PublicProfileDetails & { id: string }) | null;
  onOpenDm?: (user: { id: string; name: string; photoUrl?: string }) => void;
}

export default function ProfilePopupModal({ isOpen, onClose, targetUser, onOpenDm }: ProfilePopupModalProps) {
  const { user, friends, addFriend, removeFriend, likeUserProfile, getProfileStats, refreshStats, blockProfile, isInteractionBlocked } = useAuth();
  const [detailsUserId, setDetailsUserId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [, refreshInventory] = useState(0);
  useEffect(()=>{if (isOpen && targetUser?.id) void refreshStats(targetUser.id)},[isOpen,targetUser?.id,refreshStats]);
  const isSelf = targetUser?.id === user.id;
  const equipment = usePublicEquipment(isOpen && targetUser && !isSelf ? [targetUser.id] : []);
  const savedProfile = !isOpen || !targetUser ? undefined : isSelf ? user : accountServerConfigured ? { ...targetUser, collection: equipment[targetUser.id] } : loadLocalProfile(targetUser.id);
  const nextExpiry = Math.min(...(savedProfile?.collection?.inlays.map(copy => copy.expiresAt) ?? []));

  useEffect(() => {
    if (isSelf || !Number.isFinite(nextExpiry)) return;
    return watchItemExpiry(nextExpiry, () => refreshInventory(revision => revision + 1));
  }, [isSelf, nextExpiry]);

  if (!isOpen || !targetUser) return null;
  const profile = savedProfile ?? targetUser;
  const collection = savedProfile?.collection;
  const featuredCharm = collection?.featuredCharm;
  const equippedInlay = featuredCharm ? collection?.charmInlays[featuredCharm] : undefined;
  const blocked = isInteractionBlocked(targetUser.id);
  const charmAction = !isSelf && !blocked && featuredCharm
    ? <GiveCharmItem key={`${targetUser.id}:${featuredCharm}`} recipientId={targetUser.id} charmId={featuredCharm} /> : null;
  const stats = getProfileStats(targetUser.id);
  const isFriend = friends.some((f) => f.id === targetUser.id);

  const handleLikeProfile = () => {
    likeUserProfile(targetUser.id);
  };

  const handleFriendAction = async () => {
    if (isFriend) {
      if (!await removeFriend(targetUser.id)) return;
      setFeedback('Removed from friends');
    } else {
      if (!await addFriend(targetUser.displayName, targetUser.id)) return;
      setFeedback('Friend request sent.');
    }
    setTimeout(() => setFeedback(null), 2000);
  };

  const handleReport = async () => {
    const details = window.prompt('Describe the issue. Include the room and time if relevant. Do not attach sensitive images.');
    if (!details?.trim()) return;
    try {
      await serverRequest('users/'+encodeURIComponent(targetUser.id)+'/report', {reason:'Profile or content',details:details.trim().slice(0,1000)});
      setFeedback('Report submitted for review.');
    } catch {
      setFeedback('Report could not be sent. Email gencvibez.support@gmail.com with the username and issue.');
    }
  };

  const handleBlock = () => {
    blockProfile({ id: targetUser.id, name: profile.displayName, photoUrl: profile.photoUrl });
    setDetailsUserId(null);
    onClose();
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
        <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-sm max-h-[90dvh] overflow-y-auto shadow-2xl relative">
          {/* Top Banner */}
          <div className="h-24 bg-gradient-to-r from-violet-200 via-indigo-100 to-pink-100 relative">
            <button
              onClick={onClose}
              className="absolute top-3 right-3 p-1.5 rounded-full bg-white/80 text-slate-700 hover:text-slate-950 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Profile Card Info */}
          <div className="px-5 pb-5 -mt-12 text-center flex flex-col items-center">
            {/* Profile photo */}
            <div className="relative mb-3">
              <div
                className="size-24 overflow-hidden rounded-xl bg-slate-100 shadow-md"
              >
                <img
                  src={profile.photoUrl.replace(/^\/public\//, '/')}
                  alt={targetUser.displayName}
                  className="w-full h-full object-cover rounded-lg bg-slate-50 aspect-square"
                />
              </div>

            </div>

            {/* Profile name */}
            <div className="flex items-center gap-1.5 justify-center">
              <h3 className="font-extrabold text-lg text-slate-900">{isSelf ? user.displayName : targetUser.displayName}</h3>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">@{targetUser.username}</p>

            <div className="mt-3"><ProfileStats likes={stats.likes} friends={stats.friends} /></div>

            <button type="button" onClick={() => setDetailsUserId(targetUser.id)}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-violet-300/30 bg-violet-500/15 px-3 py-2.5 text-sm font-bold text-violet-900 hover:bg-violet-500/25">
              <ContactRound aria-hidden="true" size={16} /> View Profile
            </button>

          </div>
        </div>
      </div>


      {detailsUserId === targetUser.id && (
        <PublicProfileDialog profile={profile} featuredCharm={featuredCharm} equippedInlay={equippedInlay}
          charmAction={charmAction} onClose={() => setDetailsUserId(null)}
          stats={<ProfileStats {...stats} onLike={isSelf || blocked ? undefined : handleLikeProfile}
            onAdd={isSelf || blocked || isFriend ? undefined : handleFriendAction} />}
          actions={!isSelf && !blocked && <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-700">
            {onOpenDm && <button type="button" onClick={() => {
              setDetailsUserId(null);
              onClose();
              onOpenDm({ id: targetUser.id, name: profile.displayName, photoUrl: profile.photoUrl });
            }} className="inline-flex items-center gap-1.5 rounded-lg bg-violet-50 px-3 py-2 text-violet-900">
              <MessageSquare size={15} aria-hidden="true" /> Send Direct Message
            </button>}
            {isFriend && <button type="button" onClick={handleFriendAction}>Remove friend</button>}
            <button type="button" onClick={handleBlock} className="inline-flex items-center gap-1"><Ban size={14} /> Block</button>
            <button type="button" onClick={handleReport} className="inline-flex items-center gap-1"><Flag size={14} /> Report</button>
          </div>}
          feedback={feedback} />
      )}
    </>
  );
}
