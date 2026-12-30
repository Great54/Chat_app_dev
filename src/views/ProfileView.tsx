import {useResumeChoice} from '../utils/resume';
import { useLiveList } from '../utils/liveList';
import { serverRequest } from '../utils/accountApi';
import AccountSafety from '../components/AccountSafety';
import ProfileCollection from '../components/ProfileCollection';
import { EMPTY_COLLECTION } from '../utils/mysteryShop';
import { coinSource } from '../utils/coinHistory';
import ProfileStats from '../components/ProfileStats';
import PublicProfileDialog from '../components/PublicProfileDialog';
import CharmDisplay from '../components/CharmDisplay';
import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
  User,
  Crown,
  Coins,
  Volume2,
  VolumeX,
  Edit3,
  History,
  Check,
  Plus,
  Shield,
  Gem,
  Package,
  FileText,
  Users,
  UserPlus,
  MessageSquare,
  Search,
  Trash2,
  LogOut,
  Camera,
  ContactRound,
} from 'lucide-react';
import VipShopModal from '../components/VipShopModal';
import BoardPostsSection from '../components/BoardPostsSection';
import ProfilePopupModal from '../components/ProfilePopupModal';
import ChangeAvatarModal from '../components/ChangeAvatarModal';
import { DEFAULT_PROFILE_COVER, getProfileCover, prepareProfileCover } from '../utils/profileCovers';

interface ProfileViewProps {
  openCompanions?: boolean;
  onOpenShop?: () => void;
  onOpenDm?: (recipient: { id: string; name: string; photoUrl?: string }) => void;
}

export default function ProfileView({ onOpenDm, onOpenShop, openCompanions }: ProfileViewProps = {}) {
  const {
    user,
    getProfileStats,
    blockedProfiles,
    unblockProfile,
    updateProfile,
    transactions: allTransactions,
    receivedCharmItems,
    soundEnabled,
    toggleMute,
    posts,
    friends,
    addFriend,
    removeFriend,
    logout,
  } = useAuth();
  const collection = user.collection ?? EMPTY_COLLECTION;
  const featuredCharm = collection.featuredCharm;
  const equippedInlay = featuredCharm ? collection.charmInlays[featuredCharm] : undefined;
  const transactions = allTransactions.filter((transaction) => transaction.userId === user.id);
  const profileTabs = useRef<HTMLDivElement>(null);
  const [publicProfileOpen, setPublicProfileOpen] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverError, setCoverError] = useState('');
  const cover = getProfileCover(user.coverUrl);
  const [editing, setEditing] = useState(false);
  const [nameInput, setNameInput] = useState(user.displayName);
  const [bioInput, setBioInput] = useState(user.bio);
  const [vipModalOpen, setVipModalOpen] = useState(false);
  const [changeAvatarOpen, setChangeAvatarOpen] = useState(false);
  const [activeTab, setActiveTab] = useResumeChoice('profile',['posts','friends','charms','items','transactions','blocked'] as const,'posts',openCompanions?'charms':undefined);

  useEffect(() => {
    if (openCompanions || activeTab!=='posts') profileTabs.current?.scrollIntoView({ block: 'center' });
  }, [openCompanions]);

  // Friends & DM state inside profile
  const [newFriendName, setNewFriendName] = useState('');
  const [friendSearchQuery, setFriendSearchQuery] = useState('');
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const filteredFriends = friends.filter((friend) =>
    friend.id !== user.id && (
      friend.displayName.toLowerCase().includes(friendSearchQuery.toLowerCase()) ||
      friend.username.toLowerCase().includes(friendSearchQuery.toLowerCase())
    ),
  );

  const {rows: pending} = useLiveList<{requestId:string;displayName:string}>(activeTab==='friends' ? 'friends/pending' : '');
  const [handled,setHandled] = useState<string[]>([]);
  async function respond(id:string,action:'accept'|'reject') {
    try {
      await serverRequest('friends/'+action+'/'+id,{});
      setHandled(prev=>[...prev,id]);
    } catch { window.alert('Could not update friend request.'); }
  }

  const handleAddFriend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFriendName.trim()) return;
    if (!await addFriend(newFriendName.trim())) return;
    window.alert('Friend request sent.');
    setNewFriendName('');
  };

  const myPostsCount = posts.filter((p) => p.authorId === user.id).length;

  const handleCoverChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;

    setCoverBusy(true);
    setCoverError('');
    try {
      updateProfile({ coverUrl: await prepareProfileCover(file) });
    } catch {
      setCoverError('Could not open that image. Try another photo.');
    } finally {
      setCoverBusy(false);
    }
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    updateProfile({
      displayName: nameInput.trim() || user.displayName,
      bio: bioInput.trim() || user.bio,
    });
    setEditing(false);
  };

  return (
    <div className="space-y-6 pb-24 max-w-3xl mx-auto animate-fadeIn">
      {/* Top Profile Card */}
      <div className="relative rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-sm">
        {/* Banner Cover */}
        <div className="relative h-32 bg-violet-900">
          <img src={cover} alt={cover === DEFAULT_PROFILE_COVER ? 'New to GenC Vibez. Hope to have fun!' : 'Your profile cover'} className="h-full w-full object-cover" />
          <div className="absolute inset-x-3 top-2 flex justify-end gap-2">
            {cover !== DEFAULT_PROFILE_COVER && (
              <button type="button" disabled={coverBusy}
                onClick={() => { updateProfile({ coverUrl: undefined }); setCoverError(''); }}
                className="rounded-lg bg-slate-950/85 px-2.5 py-1.5 text-xs font-semibold text-white">
                Use default
              </button>
            )}
            <label className="relative flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-950/85 px-2.5 py-1.5 text-xs font-semibold text-white focus-within:ring-2 focus-within:ring-white">
              <Camera size={14} aria-hidden="true" />
              {coverBusy ? 'Saving cover…' : 'Change cover'}
              <input type="file" accept="image/*" aria-label="Change cover" disabled={coverBusy}
                onChange={handleCoverChange} className="sr-only" />
            </label>
          </div>
          {coverError && <p role="alert" className="absolute bottom-2 left-3 rounded-lg bg-slate-950 px-2.5 py-1 text-xs text-white">{coverError}</p>}
        </div>

        {/* User Info Bar */}
        <div className="px-6 pb-6 -mt-16 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="flex flex-col sm:flex-row items-center sm:items-end gap-4 text-center sm:text-left">
            {/* Profile photo and change-photo control */}
            <div className="relative group">
              <div
                onClick={() => setChangeAvatarOpen(true)}
                className="size-28 cursor-pointer overflow-hidden rounded-xl bg-slate-100 shadow-md transition-transform group-hover:scale-102"
                title="Click to change profile picture"
              >
                <img
                  src={user.photoUrl}
                  alt={user.displayName}
                  className="w-full h-full object-cover rounded-lg bg-slate-100 aspect-square"
                />
              </div>

              {/* Camera Change Icon Overlay */}
              <button
                type="button"
                onClick={() => setChangeAvatarOpen(true)}
                className="absolute bottom-1 right-1 p-2 rounded-lg bg-teal-500 hover:bg-teal-400 text-zinc-950 shadow-md transition-all group-hover:scale-110 flex items-center justify-center"
                title="Change Profile Picture"
              >
                <Camera className="w-3.5 h-3.5 stroke-[2.5]" />
              </button>

            </div>

            <div>
              <div className="flex items-center justify-center sm:justify-start gap-2">
                <h2 className="text-xl sm:text-2xl font-black text-slate-900">{user.displayName}</h2>
              </div>
              <p className="text-xs text-slate-600 mt-0.5">@{user.username}</p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button type="button" onClick={() => setPublicProfileOpen(true)}
              className="flex items-center gap-1.5 rounded-xl border border-violet-300/30 bg-violet-500/15 px-3 py-2 text-xs font-bold text-violet-900 hover:bg-violet-500/25">
              <ContactRound aria-hidden="true" size={15} /> View Profile
            </button>
            <button
              onClick={() => setChangeAvatarOpen(true)}
              className="px-3 py-2 rounded-xl bg-teal-500/15 border border-teal-500/30 hover:bg-teal-500/25 text-teal-800 text-xs font-bold flex items-center gap-1.5 transition-colors shadow-xs"
            >
              <Camera className="w-3.5 h-3.5 text-teal-400" />
              <span>Change Photo</span>
            </button>
            <button
              data-guide="edit" onClick={() => setEditing(!editing)}
              className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 hover:border-purple-500/40 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <Edit3 className="w-3.5 h-3.5 text-purple-400" />
              <span>{editing ? 'Cancel' : 'Edit Profile'}</span>
            </button>
            <button
              onClick={() => setVipModalOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 text-zinc-950 font-black text-xs flex items-center gap-1.5 shadow-md shadow-amber-500/20 hover:from-amber-300 hover:to-amber-400 transition-all"
            >
              <Crown className="w-3.5 h-3.5 fill-current" />
              <span>Memberships</span>
            </button>
            <button
              onClick={logout}
              className="px-3.5 py-2 rounded-xl bg-rose-500/10 border border-rose-500/20 hover:bg-rose-500/20 text-rose-800 text-xs font-bold flex items-center gap-1.5 transition-colors"
              title="Log out of GenC Vibez"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log Out</span>
            </button>
          </div>
        </div>

        <AccountSafety profile/>
{/* Bio text */}
        <div className="px-6 pb-6 pt-2 border-t border-slate-200">
          {editing ? (
            <form onSubmit={handleSaveProfile} className="space-y-3">
              <div>
                <label className="text-xs text-slate-600 font-semibold block mb-1">Display Name</label>
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-none focus:border-purple-400"
                />
              </div>
              <div>
                <label className="text-xs text-slate-600 font-semibold block mb-1">Bio</label>
                <textarea
                  rows={3}
                  value={bioInput}
                  onChange={(e) => setBioInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-none focus:border-purple-400"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs"
              >
                Save Changes
              </button>
            </form>
          ) : (
            <p className="text-xs text-slate-700 leading-relaxed max-w-xl">
              {user.bio || 'Living the vibez life. Ready to game & chat! ✨'}
            </p>
          )}
        </div>
      </div>

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4" aria-label="Profile companion">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {!featuredCharm && <p className="text-sm text-slate-700">Choose a companion to feature on your profile.</p>}
          <button type="button"
            onClick={() => { setActiveTab('charms'); profileTabs.current?.scrollIntoView({ block: 'nearest' }); }}
            className="ml-auto rounded-lg border border-violet-300/40 px-3 py-2 text-xs font-semibold text-violet-900 hover:bg-violet-300/15">
            Manage collection
          </button>
        </div>
        {featuredCharm && <CharmDisplay charmId={featuredCharm} inlayId={equippedInlay} light />}
      </section>

      {/* Synthesized Audio Settings */}
      <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-lg space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs text-slate-600 font-bold uppercase tracking-wider">Web Audio SFX</span>
          {soundEnabled ? <Volume2 className="w-4 h-4 text-purple-400" /> : <VolumeX className="w-4 h-4 text-slate-600" />}
        </div>
        <div className="text-sm font-bold text-slate-900">
          {soundEnabled ? 'Synthesized SFX On' : 'Muted'}
        </div>
        <button
          onClick={toggleMute}
          className={`w-full py-1.5 rounded-xl text-xs font-bold border transition-colors flex items-center justify-center gap-1.5 ${
            soundEnabled
              ? 'bg-purple-500/20 border-purple-500/40 text-purple-800'
              : 'bg-slate-100 border-slate-200 text-slate-600'
          }`}
        >
          <span>{soundEnabled ? 'Disable Sounds' : 'Enable Sounds'}</span>
        </button>
      </div>

      {/* Navigation Tabs for Profile Content */}
      <div ref={profileTabs} className="flex items-center gap-2 border-b border-slate-200 pb-3 overflow-x-auto scroll-mt-20">
        <button
          data-guide="posts" onClick={() => setActiveTab('posts')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 ${
            activeTab === 'posts'
              ? 'bg-purple-600 text-white shadow-lg shadow-purple-600/30'
              : 'bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>My Board Posts</span>
          <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-pink-500/30 text-pink-900 font-black">
            {myPostsCount}
          </span>
        </button>

        <button
          data-guide="friends" onClick={() => setActiveTab('friends')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 ${
            activeTab === 'friends'
              ? 'bg-purple-600 text-white shadow-lg shadow-purple-600/30'
              : 'bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Friends & Crew</span>
          <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-indigo-500/30 text-indigo-900 font-black">
            {friends.length}
          </span>
        </button>

        <button type="button" aria-pressed={activeTab === 'blocked'} data-guide="blocked" onClick={() => setActiveTab('blocked')}
          className="shrink-0 rounded-xl border border-slate-200 bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700 aria-pressed:bg-violet-700 aria-pressed:text-white">
          Blocked
        </button>

        {([{ id: 'charms', label: 'Companions', Icon: Gem }, { id: 'items', label: 'Items', Icon: Package }] as const).map(({ id, label, Icon }) => (
          <button key={id} data-guide={id} type="button" aria-pressed={activeTab === id} onClick={() => setActiveTab(id)}
            className={`flex shrink-0 items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${activeTab === id ? 'bg-purple-600 text-white' : 'border border-slate-200 bg-slate-100 text-slate-700 hover:bg-violet-50'}`}>
            <Icon aria-hidden="true" className="h-4 w-4" /> {label}
          </button>
        ))}

        <button
          data-guide="transactions" onClick={() => setActiveTab('transactions')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shrink-0 ${
            activeTab === 'transactions'
              ? 'bg-purple-600 text-white shadow-lg shadow-purple-600/30'
              : 'bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200'
          }`}
        >
          <History className="w-4 h-4" />
          <span>Coin History</span>
          <span className="text-[10px] text-slate-600">({transactions.length})</span>
        </button>
      </div>

      {/* Tab 1: User's Board Posts (can post, view, like, comment) */}
      {activeTab === 'blocked' && (
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4" aria-labelledby="blocked-heading">
          <h3 id="blocked-heading" className="font-bold text-slate-900">Blocked users</h3>
          {blockedProfiles.length ? <ul className="space-y-2">
            {blockedProfiles.map(profile => (
              <li key={profile.id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
                <span className="min-w-0 truncate font-semibold text-slate-800">{profile.name}</span>
                <button type="button" onClick={() => unblockProfile(profile.id)}
                  aria-label={`Unblock ${profile.name}`} className="rounded-lg bg-violet-100 px-3 py-2 text-sm font-bold text-violet-900 hover:bg-violet-200">
                  Unblock
                </button>
              </li>
            ))}
          </ul> : <p className="text-sm text-slate-600">You haven’t blocked anyone.</p>}
        </section>
      )}

      {activeTab === 'posts' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-600 px-1">
            <span>Posts you created from any room or from your profile appear here.</span>
          </div>
          <div className="profile-posts-light"><BoardPostsSection filterAuthorId={user.id} onOpenDm={onOpenDm} /></div>
        </div>
      )}

      {/* Tab 2: Friends & Social Crew in Profile Section */}
      {activeTab === 'friends' && (
        <div className="space-y-4 animate-fadeIn">
          {/* Header & Add Friend Bar */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 shadow-xl space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-extrabold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                  <Users className="w-4 h-4 text-purple-400" />
                  <span>Online friends ({friends.length})</span>
                </h3>
                <p className="text-xs text-slate-600">
                  Direct message and see who is online across rooms
                </p>
              </div>

              {/* Add Friend Form */}
              <form onSubmit={handleAddFriend} className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Add friend by username..."
                  value={newFriendName}
                  onChange={(e) => setNewFriendName(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs placeholder:text-slate-600 focus:outline-none focus:border-purple-400"
                />
                <button
                  type="submit"
                  disabled={!newFriendName.trim()}
                  className="px-3.5 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 active:scale-95 text-white font-extrabold text-xs transition-all shadow-md shadow-purple-600/30 disabled:opacity-40 flex items-center gap-1"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </form>
            </div>

            {/* Filter Input */}
            <div className="relative max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-600 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search friends..."
                value={friendSearchQuery}
                onChange={(e) => setFriendSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs placeholder:text-slate-600 focus:outline-none focus:border-purple-400"
              />
            </div>
          </div>

          {pending.filter(r=>!handled.includes(r.requestId)).map(r=><div className="flex items-center gap-3 p-3 text-sm" key={r.requestId}>
            <span className="flex-1">{r.displayName} sent a friend request</span>
            <button type="button" onClick={()=>respond(r.requestId,'accept')}>Accept</button>
            <button type="button" onClick={()=>respond(r.requestId,'reject')}>Decline</button>
          </div>)}
          {/* Friends List Grid */}
          {filteredFriends.length === 0 ? (
            <div className="py-12 text-center rounded-2xl bg-slate-50 p-6 space-y-2">
              <Users className="w-8 h-8 text-zinc-600 mx-auto" />
              <h4 className="font-bold text-sm text-slate-700">
                {friendSearchQuery ? 'No friends match your search' : 'No friends online right now'}
              </h4>
              <p className="text-xs text-slate-600 max-w-xs mx-auto">
                Add friends using their username or tap any member avatar in rooms to connect!
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredFriends.map((friend) => (
                <div
                  key={friend.id}
                  className="p-3.5 rounded-2xl bg-white border border-slate-200 hover:border-purple-500/40 transition-all flex flex-col justify-between space-y-3 shadow-lg group"
                >
                  <div className="flex items-start gap-3">
                    {/* Avatar with online status dot */}
                    <div
                      onClick={() => setSelectedUser(friend)}
                      className="relative cursor-pointer shrink-0"
                    >
                      <div
                        className="size-12 overflow-hidden rounded-xl bg-slate-100"
                      >
                        <img
                          src={friend.photoUrl}
                          alt={friend.displayName}
                          className="w-full h-full object-cover rounded-[10px]"
                        />
                      </div>
                      <div
                        className={`absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full border-2 border-[#120e24] ${
                          friend.status === 'online' ? 'bg-emerald-400' : 'bg-zinc-600'
                        }`}
                        title={friend.status}
                      />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h4 className="font-extrabold text-sm text-slate-900 truncate group-hover:text-purple-800 transition-colors">
                          {friend.displayName}
                        </h4>
                      </div>
                      <p className="text-[11px] text-slate-600 truncate">@{friend.username}</p>
                      <div className="flex items-center gap-2 mt-0.5 text-[10px]">
                        <span className={friend.status === 'online' ? 'text-emerald-400 font-bold' : 'text-slate-600'}>
                          {friend.status === 'online' ? 'Online' : 'Offline'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Actions Bar */}
                  <div className="flex items-center gap-2 pt-2 border-t border-slate-200">
                    <button
                      onClick={() => onOpenDm?.({ id: friend.id, name: friend.displayName, photoUrl: friend.photoUrl })}
                      className="flex-1 py-1.5 px-2.5 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 text-purple-900 border border-purple-500/30 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-purple-800" />
                      <span>Message</span>
                    </button>


                    <button
                      onClick={() => removeFriend(friend.id)}
                      className="p-1.5 rounded-xl bg-slate-50 hover:bg-rose-500/20 text-slate-600 hover:text-rose-400 transition-colors"
                      title="Remove Friend"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {(activeTab === 'charms' || activeTab === 'items') && (
        <ProfileCollection tab={activeTab} collection={collection}
          onChange={(next) => updateProfile({ collection: next })} receivedItems={receivedCharmItems} onOpenShop={onOpenShop} />
      )}

      {/* Tab 3: Coin Transactions History */}
      {activeTab === 'transactions' && (
        <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xl space-y-3 animate-fadeIn">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-purple-400" />
              <h3 className="font-extrabold text-sm text-slate-900">Coin Transactions</h3>
            </div>
            <span className="text-[10px] text-slate-600">{transactions.length} records</span>
          </div>

          <div className="divide-y divide-slate-200 max-h-60 overflow-y-auto">
            {!transactions.length && <p className="py-3 text-sm text-slate-600">No coin activity yet.</p>}
            {transactions.map((tx) => {
              const isPositive = tx.amount >= 0;
              return (
                <div key={tx.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold text-slate-900">{coinSource(tx)}</p>
                    <p className="mt-0.5 text-slate-700">{tx.description}</p>
                    <span className="text-[10px] text-slate-600">{tx.createdAt}</span>
                  </div>
                  <div
                    className={`font-black flex items-center gap-1 ${
                      isPositive ? 'text-emerald-800' : 'text-rose-800'
                    }`}
                  >
                    <Coins className="w-3.5 h-3.5 fill-current" />
                    <span>
                      {isPositive ? `+${tx.amount}` : tx.amount}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <VipShopModal isOpen={vipModalOpen} onClose={() => setVipModalOpen(false)} />

      {publicProfileOpen && (
        <PublicProfileDialog profile={user} stats={<ProfileStats {...getProfileStats(user.id)} />} featuredCharm={featuredCharm} equippedInlay={equippedInlay} onClose={() => setPublicProfileOpen(false)} />
      )}

      {/* Inspect Profile Modal */}
      <ProfilePopupModal
        isOpen={!!selectedUser}
        onClose={() => setSelectedUser(null)}
        targetUser={selectedUser}
        onOpenDm={onOpenDm}
      />


      {/* Change Avatar Modal */}
      <ChangeAvatarModal
        isOpen={changeAvatarOpen}
        onClose={() => setChangeAvatarOpen(false)}
      />
    </div>
  );
}
