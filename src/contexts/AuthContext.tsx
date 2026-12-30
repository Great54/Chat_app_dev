import { importDeviceData } from '../utils/accountData';
import type { Collection } from '../utils/mysteryShop';
import { openAccountChest } from '../utils/arenaInventory';
import { watchNotifications } from '../utils/liveNotifications';
import { accountRequest, localPreview, accountServerConfigured, accountToken, serverRequest } from '../utils/accountApi';
import { createId } from '../utils/createId';
import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { User, VipTier, Friend, Notification, CoinTransaction, Post, PostComment } from '../types';
import { INITIAL_USER, INITIAL_ROOMS } from '../utils/storage';
import { playNotificationSound, setSoundsEnabled, areSoundsEnabled, playWinSound, playMessageSound } from '../utils/sound';
import { CHARMS, EMPTY_COLLECTION, INLAYS, MYSTERY_BOXES, expireCollection, openMysteryBox, type ScratchPack, type CharmId, type InlayId } from '../utils/mysteryShop';
import { applyCharmGifts, CHARM_GIFT_KEY, loadCharmGifts, validateCharmGift, type CharmItemGift } from '../utils/charmItemGifts';
import { watchItemExpiry } from '../utils/watchItemExpiry';
import { loadLocalProfile, readLocalUser, saveLocalProfile } from '../utils/localProfiles';
import { localSpinDay, SPIN_PRIZES, spinsRemaining } from '../utils/dailySpin';
import confetti from 'canvas-confetti';

function cleanPosts(posts:Post[]) {
  return posts.filter(p=>!/^post-[123]$/.test(p.id) && !/^user-[a-z]/.test(p.authorId))
    .map(p=>({...p,comments:p.comments.filter(c=>!c.id.startsWith('bot-c-') && !/^user-[a-z]/.test(c.authorId))}));
}

const NOTIFICATION_MAX_AGE_MS = 8 * 24 * 60 * 60 * 1000;
const NOTIFICATION_LIMIT = 80;
const LEGACY_TIME_UNITS = { m: 60_000, h: 3_600_000, d: 86_400_000 };

function retainNotifications(notifications: Notification[], now = Date.now()): Notification[] {
  return notifications
    .filter(n => !/^(n-like-[12]|n-friend-1|n1|n3|fn-\d+)$/.test(n.id))
    .filter(n => !(n.type === 'profile_like' && /^like-\d+$/.test(n.id)))
    .filter(({ title }) => !/^(new room member$|level up!)/i.test(title.trim()))
    .map((notification) => {
      if (notification.type === 'gift' && /^(Charm item received|Item added to your charm)$/.test(notification.title)) {
        notification = {
          ...notification,
          title: notification.title.replace(/charm/gi, word => word === 'Charm' ? 'Companion' : 'companion'),
          message: notification.message.replace(/ charm\.$/, ' companion.'),
        };
      }
      if (notification.createdAt !== undefined) return { ...notification, createdAt: notification.createdAt };

      // Older browser data only has the relative time shown in the UI.
      const age = notification.time.match(/^(\d+)\s*([mhd])(?:inutes?|ours?|ays?)? ago$/i);
      const unit = age?.[2].toLowerCase() as keyof typeof LEGACY_TIME_UNITS | undefined;
      const elapsed = age && unit ? Number(age[1]) * LEGACY_TIME_UNITS[unit] : 0;
      return { ...notification, createdAt: now - elapsed };
    })
    .filter(({ createdAt }) => createdAt > now - NOTIFICATION_MAX_AGE_MS)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, NOTIFICATION_LIMIT);
}

function mergeCharmGiftNotifications(userId: string, current: Notification[], gifts: CharmItemGift[]): Notification[] {
  const known = new Set(current.map(({ id }) => id));
  const received = gifts.flatMap((gift): Notification[] => {
    const id = `charm-item:${gift.id}`;
    const item = INLAYS[gift.itemId];
    const charm = CHARMS[gift.charmId];
    const createdAt = Date.parse(gift.sentAt);
    if (gift.recipientId !== userId || known.has(id) || !item || !charm || !Number.isFinite(createdAt)) return [];
    known.add(id);
    return [{
      id,
      title: 'Companion item received',
      message: `${gift.senderName} sent ${item.name} to your ${charm.name} companion.`,
      type: 'gift',
      time: new Date(createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
      createdAt,
      read: false,
    }];
  });
  return retainNotifications([...current, ...received]);
}

function loadNotifications(userId: string, allowLegacy = false): Notification[] {
  const saved = localStorage.getItem(`genc_notifications:${userId}`)
    ?? (allowLegacy ? localStorage.getItem('genc_notifications') : null);
  return mergeCharmGiftNotifications(userId, saved ? JSON.parse(saved) : [], accountServerConfigured ? [] : loadCharmGifts());
}

export interface BlockedProfile {
  id: string;
  name: string;
  photoUrl?: string;
}

const BLOCKED_PREFIX = 'genc_blocked:';

function loadBlockedProfiles(userId: string): BlockedProfile[] {
  const saved = localStorage.getItem(BLOCKED_PREFIX + userId);
  return saved ? JSON.parse(saved) : [];
}

interface AuthContextType {
  user: User;
  favoriteRoomIds: string[];
  notifications: Notification[];
  friends: Friend[];
  transactions: CoinTransaction[];
  posts: Post[];
  soundEnabled: boolean;
  toggleFavorite: (roomId: string) => void;
  giftCharmItem: (recipientId: string, charmId: CharmId, itemId: InlayId) => Promise<string | null>;
  receivedCharmItems: CharmItemGift[];
  updateProfile: (updates: Partial<User>) => void;
  addCoins: (amount: number, description: string, type?: CoinTransaction['type']) => boolean;
  customizeAura: (auraType: User['auraType'], auraColor: string) => void;
  showPaidVip: (tier: VipTier, paidThrough: number | null) => void;
  claimDailySpin: () => Promise<number | null>;
  buyMysteryBox: (boxId: string, requestId: string) => Promise<ScratchPack | null>;
  revealScratchCard: (packId: string, index: number) => void;
  toggleMute: () => void;
  markNotificationsAsRead: () => void;
  autoJoin: () => { roomId: string; roomName: string } | null;
  addFriend: (usernameOrName: string, targetId?: string) => Promise<boolean>;
  removeFriend: (id: string) => Promise<boolean>;
  createPost: (roomId: string, roomName: string, text: string, imageBase64?: string | null) => void;
  likePost: (postId: string) => void;
  commentOnPost: (postId: string, text: string) => void;
  blockedProfiles: BlockedProfile[];
  blockProfile: (profile: BlockedProfile) => void;
  unblockProfile: (id: string) => void;
  isInteractionBlocked: (id: string) => boolean;
  refreshStats: (targetId:string)=>Promise<void>;
  getProfileStats: (targetId: string) => { likes: number; friends: number; liked: boolean };
  likeUserProfile: (targetUserId: string) => void;
  reportPost: (postId: string, reason: string, details?: string) => void;
  isAuthenticated: boolean;
  showWelcomeTour: boolean;
  dismissWelcomeTour: () => void;
  login: (userIdOrEmail: string, password: string) => Promise<{ success: boolean; error?: string }>;
  signup: (username: string, email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
}

const PROFILE_LIKE_PREFIX = 'genc_profile_like:';

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User>(() => {
    const saved = localStorage.getItem('genc_user');
    const profile = saved ? readLocalUser(saved) : INITIAL_USER;
    return profile.id==='user-me' ? INITIAL_USER : profile;
  });

  useEffect(() => {
    if (accountServerConfigured) return;
    function refreshGifts(event: StorageEvent) {
      if (event.key !== CHARM_GIFT_KEY) return;
      const gifts = loadCharmGifts();
      setUser((current) => applyCharmGifts(current, gifts));
      setNotificationInbox((inbox) => ({
        ...inbox,
        notifications: mergeCharmGiftNotifications(inbox.userId, inbox.notifications, gifts),
      }));
    }
    window.addEventListener('storage', refreshGifts);
    return () => window.removeEventListener('storage', refreshGifts);
  }, []);

  useEffect(() => {
    if (!user.collection?.inlays.length) return;
    const nextExpiry = Math.min(...user.collection.inlays.map(copy => copy.expiresAt));
    const expire = () => setUser(current => {
      if (!current.collection) return current;
      const collection = expireCollection(current.collection);
      return collection === current.collection ? current : { ...current, collection };
    });
    return watchItemExpiry(nextExpiry, expire);
  }, [user.collection]);

  async function giftCharmItem(recipientId: string, charmId: CharmId, itemId: InlayId) {
    if (accountServerConfigured) {
      if (isInteractionBlocked(recipientId)) return 'You can’t send an item to this profile.';
      const copy = user.collection?.inlays.find(c => c.itemId === itemId && c.expiresAt > Date.now());
      if (!copy) return 'That item has expired.';
      try {
        await serverRequest('companion-gifts', { recipientId, charmId, itemCopyId: copy.copyId });
        setUser(current => current.id !== user.id || !current.collection ? current : {
          ...current, collection: expireCollection({ ...current.collection,
            inlays: current.collection.inlays.filter(c => c.copyId !== copy.copyId) }),
        });
        return null;
      } catch (error) {
        return error instanceof Error ? error.message : 'Could not send gift.';
      }
    }
    function transfer() {
      const sender = loadLocalProfile(user.id) ?? user;
      const recipient = loadLocalProfile(recipientId);
      if (isInteractionBlocked(recipientId)) return 'You can’t send an item to this profile.';
      const problem = validateCharmGift(sender, recipient, charmId, itemId);
      if (problem) return problem;
      const copy = sender.collection?.inlays.find(copy => copy.itemId === itemId && copy.expiresAt > Date.now());
      if (!copy) return 'That item has expired.';
      const gifts = [...loadCharmGifts(), {
        id: createId(), senderId: sender.id, senderName: sender.displayName,
        recipientId, charmId, itemId, itemCopyId: copy.copyId, expiresAt: copy.expiresAt, sentAt: new Date().toISOString(),
      }];
      localStorage.setItem(CHARM_GIFT_KEY, JSON.stringify(gifts));
      setUser(applyCharmGifts(sender, gifts));
      return null;
    }

    try {
      return navigator.locks ? await navigator.locks.request(CHARM_GIFT_KEY, transfer) : transfer();
    } catch {
      return 'Could not send the item. Try again.';
    }
  }

  const [paidVip, setPaidVip] = useState<{ userId: string; tier: VipTier; until: number } | null>(null);
  const paidVipTier = paidVip?.userId === user.id && paidVip.until > Date.now() ? paidVip.tier : null;
  const displayVipTier = user.vipTier === 'elite' ? 'elite' : paidVipTier ?? user.vipTier;

  useEffect(() => {
    if (!paidVip) return;
    const timer = window.setInterval(() => {
      if (paidVip.until <= Date.now()) setPaidVip(null);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [paidVip]);

  function showPaidVip(tier: VipTier, paidThrough: number | null) {
    setPaidVip(tier && paidThrough ? { userId: user.id, tier, until: paidThrough * 1000 } : null);
  }

  const [favoriteRoomIds, setFavoriteRoomIds] = useState<string[]>(() => {
    const saved = localStorage.getItem('genc_favorites');
    return saved ? JSON.parse(saved) : ['room-world', 'room-games'];
  });

  const [notificationInbox, setNotificationInbox] = useState(() => ({
    userId: user.id,
    notifications: loadNotifications(user.id, true),
  }));
  if (notificationInbox.userId !== user.id) {
    setNotificationInbox({ userId: user.id, notifications: loadNotifications(user.id) });
  }
  const [serverInbox, setServerInbox] = useState<{ userId: string; notifications: Notification[] }>();
  const notifications = retainNotifications([
    ...notificationInbox.notifications,
    ...(serverInbox?.userId === user.id ? serverInbox.notifications : []),
  ]);

  const setNotifications = (update: (current: Notification[]) => Notification[]) => {
    setNotificationInbox((inbox) => ({ ...inbox, notifications: update(inbox.notifications) }));
  };

  const [friendBook, setFriendBook] = useState<{userId:string; friends:Friend[]}>({userId:'',friends:[]});
  const friends = friendBook.userId === user.id ? friendBook.friends : [];
  async function refreshFriends() {
    const token = accountToken();
    if (!accountServerConfigured || !token) return;
    const list = await serverRequest<(Friend & {onlineStatus:boolean})[]>('friends/list').catch(()=>[]);
    if (token===accountToken()) setFriendBook({userId:user.id,friends:list.filter(f=>f.onlineStatus).map(f=>({
      ...f, status:'online', photoUrl:f.photoUrl || '/avatars/default-1-panda.png',
    }))});
  }
  const [, refreshProfileStats] = useState(0);

  useEffect(() => {
    function refresh(event: StorageEvent) {
      if (!event.key || event.key.startsWith(PROFILE_LIKE_PREFIX)) {
        refreshProfileStats(version => version + 1);
      }
    }
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);

  const [blockedBook, setBlockedBook] = useState(() => ({ userId: user.id, profiles: loadBlockedProfiles(user.id) }));
  if (blockedBook.userId !== user.id) setBlockedBook({ userId: user.id, profiles: loadBlockedProfiles(user.id) });
  const blockedProfiles = blockedBook.userId === user.id ? blockedBook.profiles : [];

  const isInteractionBlocked = (id: string) => blockedProfiles.some(profile => profile.id === id)
    || loadBlockedProfiles(id).some(profile => profile.id === user.id);

  function blockProfile(profile: BlockedProfile) {
    if (profile.id === user.id) return;
    const current = loadBlockedProfiles(user.id);
    if (current.some(entry => entry.id === profile.id)) return;
    const profiles = [...current, profile];
    localStorage.setItem(BLOCKED_PREFIX + user.id, JSON.stringify(profiles));
    setBlockedBook({ userId: user.id, profiles });
    if (friends.some(f=>f.id===profile.id)) void removeFriend(profile.id);
  }

  function unblockProfile(id: string) {
    const profiles = loadBlockedProfiles(user.id).filter(profile => profile.id !== id);
    localStorage.setItem(BLOCKED_PREFIX + user.id, JSON.stringify(profiles));
    setBlockedBook({ userId: user.id, profiles });
  }

  useEffect(() => {
    function refreshBlocks(event: StorageEvent) {
      if (!event.key?.startsWith(BLOCKED_PREFIX)) return;
      if (event.key === BLOCKED_PREFIX + user.id) setBlockedBook({ userId: user.id, profiles: loadBlockedProfiles(user.id) });
      else refreshProfileStats(version => version + 1);
    }
    window.addEventListener('storage', refreshBlocks);
    return () => window.removeEventListener('storage', refreshBlocks);
  }, [user.id]);

  const [transactions, setTransactions] = useState<CoinTransaction[]>(() => {
    const saved = localStorage.getItem('genc_transactions');
    return saved ? JSON.parse(saved) : [];
  });

  const [posts, setPosts] = useState<Post[]>(() => {
    if (accountServerConfigured) return [];
    const saved = localStorage.getItem('genc_posts');
    return saved ? cleanPosts(JSON.parse(saved)) : [];
  });

  const [soundEnabled, setSoundEnabledState] = useState(areSoundsEnabled());
  const [showWelcomeTour,setShowWelcomeTour] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    return accountServerConfigured
      ? Boolean(accountToken()) && localStorage.getItem('genc_server_authenticated') === 'true'
      : localPreview && /^user-\d+$/.test(user.id) && localStorage.getItem('genc_is_authenticated') === 'true';
  });

  useEffect(() => {
    if (!isAuthenticated) return;
    return watchNotifications(items => setServerInbox({ userId: user.id, notifications: items }));
  }, [isAuthenticated, user.id]);

  useEffect(() => {
    if (!accountServerConfigured) localStorage.setItem('genc_posts', JSON.stringify(posts));
  }, [posts]);

  useEffect(() => {
    if (isAuthenticated) saveLocalProfile(user);
  }, [user, isAuthenticated]);

  const [serverGifts, setServerGifts] = useState<CharmItemGift[]>([]);
  const equipmentQueue = React.useRef(Promise.resolve());
  useEffect(() => {
    if (!accountServerConfigured || !isAuthenticated) return;
    let active = true;
    let busy = false;
    const refresh = async () => {
      if (busy || document.hidden) return;
      busy = true;
      const revision = equipmentQueue.current;
      try {
        await revision;
        const [collection, gifts, board, wallet] = await Promise.all([
          serverRequest<Collection>('equipment'), serverRequest<CharmItemGift[]>('companion-gifts'),
          serverRequest<Post[]>('boards'),
          serverRequest<{coins:number}>('shop/arena-inventory').catch(()=>null),
        ]);
        if (!active) return;
        if (revision === equipmentQueue.current) {
          setUser(current => current.id === user.id ? { ...current, collection, coins:wallet?.coins??current.coins } : current);
        }
        setServerGifts(gifts);
        setPosts(cleanPosts(board));
        setNotificationInbox(inbox => ({ ...inbox,
          notifications: mergeCharmGiftNotifications(inbox.userId, inbox.notifications, gifts) }));
      } catch (error) {
        console.warn('Account refresh failed, retrying', error);
      } finally { busy = false; }
    };
    void refresh();
    const timer = window.setInterval(refresh, 6000);
    window.addEventListener('focus', refresh);
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [isAuthenticated, user.id]);

  async function writeBoard(body: object) {
    const token = accountToken();
    try {
      await serverRequest('boards', body, token);
      const board = await serverRequest<Post[]>('boards', undefined, token);
      if (token === accountToken()) setPosts(cleanPosts(board));
    } catch {
      window.alert('Board update failed. Please try again.');
    }
  }

  useEffect(() => {
    localStorage.setItem('genc_favorites', JSON.stringify(favoriteRoomIds));
  }, [favoriteRoomIds]);

  useEffect(() => {
    const { userId, notifications } = notificationInbox;
    localStorage.setItem(`genc_notifications:${userId}`, JSON.stringify(notifications));
    localStorage.removeItem('genc_notifications');
    const oldest = notifications[notifications.length - 1];
    if (oldest?.createdAt === undefined) return;

    const timeout = window.setTimeout(
      () => setNotificationInbox((current) =>
        current.userId === userId
          ? { ...current, notifications: retainNotifications(current.notifications) }
          : current,
      ),
      Math.max(0, oldest.createdAt + NOTIFICATION_MAX_AGE_MS - Date.now()),
    );
    return () => window.clearTimeout(timeout);
  }, [notificationInbox]);

  const addNotification = (notification: Notification) => {
    const createdAt = Date.now();
    setNotifications((current) =>
      retainNotifications([{ ...notification, createdAt }, ...current], createdAt),
    );
  };

  useEffect(() => {
    if (!isAuthenticated || !accountServerConfigured) return;
    void refreshFriends();
    const timer = window.setInterval(refreshFriends, 8000);
    return () => clearInterval(timer);
  }, [user.id, isAuthenticated]);

  useEffect(() => {
    localStorage.setItem('genc_transactions', JSON.stringify(transactions));
  }, [transactions]);

  const toggleFavorite = (roomId: string) => {
    setFavoriteRoomIds((prev) =>
      prev.includes(roomId) ? prev.filter((id) => id !== roomId) : [...prev, roomId]
    );
  };

  const updateProfile = (updates: Partial<User>) => {
    setUser((prev) => ({ ...prev, ...updates }));
    if (accountToken()) {
      const fields = {
        displayName: updates.displayName,
        photoUrl: updates.photoUrl,
        bio: updates.bio,
        bannerUrl: 'coverUrl' in updates ? updates.coverUrl ?? null : undefined,
      };
      if (Object.values(fields).some(value => value !== undefined)) {
        void serverRequest('users/profile', fields, accountToken(), 'PUT').catch(() => addNotification({
          id: createId(), title: 'Profile sync failed', message: 'Save the profile again to sync your changes.',
          type: 'system', time: 'Just now', read: false,
        }));
      }
    }
    if (!updates.collection) return;
    if (accountServerConfigured) {
      const { featuredCharm, charmInlays } = updates.collection;
      const token = accountToken();
      equipmentQueue.current = equipmentQueue.current.then(async () => {
        await serverRequest('equipment', { featuredCharm, charmInlays }, token);
      }).catch(() => window.alert('Equipment update failed. Please try again.'));
    }

    for (const charmId of updates.collection.charms) {
      const itemId = updates.collection.charmInlays[charmId];
      if (!itemId || itemId === user.collection?.charmInlays[charmId]) continue;
      addNotification({
        id: createId(),
        title: 'Item added to your companion',
        message: `You added ${INLAYS[itemId].name} to your ${CHARMS[charmId].name} companion.`,
        type: 'gift',
        time: 'Just now',
        read: false,
      });
    }
  };

  const addCoins = (amount: number, description: string, type: CoinTransaction['type'] = 'top_up'): boolean => {
    if (amount < 0 && user.coins + amount < 0) {
      return false; // Insufficient coins
    }
    setUser((prev) => ({ ...prev, coins: Math.max(0, prev.coins + amount) }));

    const tx: CoinTransaction = {
      id: createId(),
      userId: user.id,
      amount,
      type,
      description,
      createdAt: 'Just now',
    };
    setTransactions((prev) => [tx, ...prev]);
    return true;
  };

  const customizeAura = (auraType: User['auraType'], auraColor: string) => {
    setUser((prev) => ({ ...prev, auraType, auraColor }));
  };

  const claimDailySpin = async (): Promise<number | null> => {
    const current = accountServerConfigured ? user : loadLocalProfile(user.id) ?? user;
    if (accountServerConfigured) {
      const award = await serverRequest<{ coins: number; prize: number; day: string }>('shop/daily-spin', {});
      setUser(previous => previous.id === user.id
        ? { ...previous, coins: award.coins, dailySpin: { day: award.day, count: 1 } } : previous);
      setTransactions(previous => [{
        id: createId(), userId: user.id, amount: award.prize, type: 'daily_spin',
        description: 'Daily Lucky Spin reward', createdAt: 'Just now',
      }, ...previous]);
      return award.prize;
    }
    const day = localSpinDay();
    if (!spinsRemaining(current.dailySpin, day)) return null;

    const prize = SPIN_PRIZES[Math.floor(Math.random() * SPIN_PRIZES.length)];
    const nextUser = {
      ...current,
      coins: current.coins + prize,
      dailySpin: { day, count: (current.dailySpin?.day === day ? current.dailySpin.count : 0) + 1 },
    };
    saveLocalProfile(nextUser);
    setUser(nextUser);
    setTransactions((previous) => [{
      id: createId(),
      userId: user.id,
      amount: prize,
      type: 'daily_spin',
      description: 'Daily Lucky Spin reward',
      createdAt: 'Just now',
    }, ...previous]);
    return prize;
  };

  const buyMysteryBox = async (boxId: string, requestId: string): Promise<ScratchPack | null> => {
    const current = accountServerConfigured ? user : loadLocalProfile(user.id) ?? user;
    const pending = current.scratchPack;
    if (pending && pending.revealed.length < pending.rewards.length) {
      setUser(current);
      return pending;
    }

    const box = MYSTERY_BOXES.find((entry) => entry.id === boxId);
    if (!box) return null;
    let collection = current.collection ?? EMPTY_COLLECTION;
    let scratchPack: ScratchPack;
    let balance: number;
    if (accountServerConfigured) {
      const receipt = await openAccountChest(boxId, requestId);
      const copies = new Map([...collection.inlays, ...receipt.copies].map(copy => [copy.copyId, copy]));
      collection = expireCollection({ ...collection, charms: [...new Set([...collection.charms, ...receipt.charms])], inlays: [...copies.values()] });
      scratchPack = {
        id: receipt.id, boxName: receipt.boxName, revealed: [],
        rewards: receipt.rewards.map(reward => reward.kind === 'coins' && reward.duplicate
          ? { ...reward, duplicate: CHARMS[reward.duplicate as CharmId]?.name ?? reward.duplicate }
          : reward),
      };
      balance = receipt.coins;
    } else {
      if (current.coins < box.price) return null;
      const opened = openMysteryBox(box, collection);
      collection = opened.collection;
      scratchPack = { id: requestId, boxName: box.name, rewards: opened.rewards, revealed: [] };
      balance = current.coins - box.price + opened.rewards.reduce(
        (sum, reward) => reward.kind === 'coins' ? sum + reward.amount : sum, 0);
    }
    const coinsWon = scratchPack.rewards.reduce((sum, reward) => reward.kind === 'coins' ? sum + reward.amount : sum, 0);
    const nextUser = { ...current, coins: balance, collection, scratchPack };
    saveLocalProfile(nextUser);
    setUser(nextUser);

    const purchase: CoinTransaction = {
      id: scratchPack.id,
      userId: user.id,
      amount: -box.price,
      type: 'box_purchase',
      description: `Opened ${box.name}`,
      createdAt: 'Just now',
    };
    const payout: CoinTransaction = {
      ...purchase,
      id: `${purchase.id}-reward`,
      amount: coinsWon,
      type: 'box_reward',
      description: `Coins from ${box.name}`,
    };
    setTransactions(previous => previous.some(entry => entry.id === purchase.id)
      ? previous : coinsWon ? [payout, purchase, ...previous] : [purchase, ...previous]);
    return scratchPack;
  };

  function revealScratchCard(packId: string, index: number) {
    const current = accountServerConfigured ? user : loadLocalProfile(user.id) ?? user;
    const pack = current.scratchPack;
    if (!pack || pack.id !== packId || !pack.rewards[index] || pack.revealed.includes(index)) return;
    const nextUser = { ...current, scratchPack: { ...pack, revealed: [...pack.revealed, index] } };
    saveLocalProfile(nextUser);
    setUser(nextUser);
  }

  const toggleMute = () => {
    const next = !soundEnabled;
    setSoundsEnabled(next);
    setSoundEnabledState(next);
  };

  const markNotificationsAsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    if (accountToken()) void serverRequest('notifications/read-all', {}).catch(() => {
      // Preserve the server's unread status if marking read failed.
    });
  };

  const autoJoin = () => {
    const available = INITIAL_ROOMS.find((r) => r.currentUserCount < r.maxCapacity);
    if (!available) return null;
    return { roomId: available.id, roomName: available.roomName };
  };

  const addFriend = async (name:string, targetId?:string) => {
    try {
      if (!accountServerConfigured) throw new Error('Friend requests require a live account.');
      const query = name.trim().replace(/^@/, '').toLowerCase();
      if (!targetId) {
        const match = await serverRequest<{id:string}>('friends/by-username/'+encodeURIComponent(query));
        targetId = match.id;
      }
      if (targetId===user.id || isInteractionBlocked(targetId)) return false;
      await serverRequest('friends/request',{receiverId:targetId});
      return true;
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Friend request failed.');
      return false;
    }
  };

  const removeFriend = async (id:string) => {
    try {
      await serverRequest('friends/'+encodeURIComponent(id),undefined,accountToken(),'DELETE');
      await refreshFriends();
      return true;
    } catch { window.alert('Could not remove friend.'); return false; }
  };

  const createPost = (roomId: string, roomName: string, text: string, imageBase64?: string | null) => {
    if (accountServerConfigured) {
      void writeBoard({ action: 'create', id: createId(), roomId, roomName, text, imageBase64 });
      return;
    }
    const newPost: Post = {
      id: `post-${Date.now()}`,
      roomId,
      roomName,
      authorId: user.id,
      authorUsername: user.username,
      authorDisplayName: user.displayName,
      authorPhotoUrl: user.photoUrl,
      authorVipTier: user.vipTier,
      text,
      imageBase64: imageBase64 || null,
      likesCount: 0,
      likedByMe: false,
      comments: [],
      createdAt: 'Just now',
    };
    setPosts((prev) => [newPost, ...prev]);
    playWinSound();
  };

  const likePost = (postId: string) => {
    if (accountServerConfigured) { void writeBoard({ id: postId, action: posts.find(p => p.id === postId)?.likedByMe ? 'unlike' : 'like' }); return; }
    setPosts((prev) =>
      prev.map((p) => {
        if (p.id === postId) {
          const wasLiked = p.likedByMe;
          return {
            ...p,
            likedByMe: !wasLiked,
            likesCount: wasLiked ? Math.max(0, p.likesCount - 1) : p.likesCount + 1,
          };
        }
        return p;
      })
    );
    playMessageSound();
  };

  const commentOnPost = (postId: string, text: string) => {
    if (accountServerConfigured) { void writeBoard({ id: postId, action: 'comment', text }); return; }
    if (!text.trim()) return;
    const newComment: PostComment = {
      id: `comment-${Date.now()}`,
      postId,
      authorId: user.id,
      authorName: user.displayName,
      authorPhoto: user.photoUrl,
      authorVipTier: user.vipTier,
      text: text.trim(),
      createdAt: 'Just now',
    };

    setPosts((prev) =>
      prev.map((p) => {
        if (p.id === postId) {
          return {
            ...p,
            comments: [...p.comments, newComment],
          };
        }
        return p;
      })
    );
    playMessageSound();

  };

  const [statsById,setStatsById] = useState<Record<string,{likes:number; friends:number; liked:boolean}>>({});
  const refreshStats = React.useCallback(async (targetId:string) => {
    if (!accountServerConfigured || !targetId) return;
    const token = accountToken();
    try {
      const data = await serverRequest<{likesCount:number;friendCount:number;hasLiked:boolean}>('users/'+encodeURIComponent(targetId)+'/profile-card');
      if (token===accountToken()) setStatsById(prev=>({...prev,[targetId]:{likes:data.likesCount,friends:data.friendCount,liked:data.hasLiked}}));
    } catch { /* Keep the previous counts if the profile is temporarily unavailable. */ }
  },[]);
  useEffect(()=>{if(isAuthenticated) void refreshStats(user.id)},[user.id,isAuthenticated,refreshStats]);
  const getProfileStats = (targetId: string) => {
    if (accountServerConfigured) return statsById[targetId] ?? {likes:0,friends:0,liked:false};
    const likePrefix = `${PROFILE_LIKE_PREFIX}${encodeURIComponent(targetId)}:`;
    const likes = Object.keys(localStorage).filter(key=>key.startsWith(likePrefix)).length;
    return { likes, friends:targetId===user.id ? friends.length : Number(friends.some(f=>f.id===targetId)),
      liked: localStorage.getItem(likePrefix + encodeURIComponent(user.id)) !== null };
  };

  const likeUserProfile = (targetUserId: string) => {
    if (targetUserId === user.id || isInteractionBlocked(targetUserId)) return;
    if (accountServerConfigured) {
      void serverRequest('users/'+encodeURIComponent(targetUserId)+'/like',{}).then(()=>refreshStats(targetUserId))
        .catch(()=>window.alert('Could not update this like.'));
      return;
    }
    const key = `${PROFILE_LIKE_PREFIX}${encodeURIComponent(targetUserId)}:${encodeURIComponent(user.id)}`;
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, 'true');
    refreshProfileStats(version => version + 1);
  };

  const reportPost = (postId: string, reason: string, details?: string) => {
    if (accountServerConfigured) { void writeBoard({ id: postId, action: 'report', text: [reason, details].filter(Boolean).join(' — ') }); return; }
    setPosts((prev) =>
      prev.map((p) => {
        if (p.id === postId) {
          return {
            ...p,
            isReportedByMe: true,
            reportReason: reason,
          };
        }
        return p;
      })
    );

    const post = posts.find((p) => p.id === postId);
    const authorName = post?.authorDisplayName || 'User';

    addNotification({
      id: `rep-${Date.now()}`,
      title: 'Content Flagged for Moderation 🛡️',
      message: `Your report on ${authorName}'s post ("${reason}") has been received. Our moderation team will review this within 24 hours.`,
      type: 'system',
      time: 'Just now',
      read: false,
    });

    playNotificationSound();
  };

  async function signInWithServer(path: 'login' | 'register', body: object) {
    let registered = false;
    try {
      type Profile = User & { bannerUrl?: string };
      const { access_token, profile: created } = await accountRequest<{ access_token: string; profile?: Profile }>(path, body);
      registered = path === 'register';
      // Older servers return just the token. New accounts have no legacy inventory.
      const profile = created ?? await accountRequest<Profile>('me', undefined, access_token);
      const saved = registered ? undefined : loadLocalProfile(profile.id) ?? (profile.id === user.id ? user : undefined);
      let collection: Collection = EMPTY_COLLECTION;
      let spinDay: string | undefined;
      if (!registered) {
        await importDeviceData(profile.id, saved, access_token);
        const [equipment, inventory] = await Promise.all([
          serverRequest<Collection>('equipment', undefined, access_token),
          serverRequest<{ spinDay?: string }>('shop/arena-inventory', undefined, access_token).catch(() => undefined),
        ]);
        collection = equipment;
        spinDay = inventory?.spinDay;
      }
      const nextUser = {
        ...INITIAL_USER,
        ...profile,
        ...saved,
        id: profile.id,
        email: profile.email,
        username: profile.username,
        displayName: profile.displayName,
        photoUrl: profile.photoUrl || '/avatars/default-1-panda.png',
        coverUrl: profile.bannerUrl ?? undefined,
        bio: profile.bio ?? '',
        coins: profile.coins,
        dailySpin: spinDay ? { day: spinDay, count: 1 } : undefined,
        collection,
        vipTier: profile.vipTier,
      };
      saveLocalProfile(nextUser);
      sessionStorage.setItem('genc_account_access_token', access_token);
      localStorage.setItem('genc_server_authenticated', 'true');
      setShowWelcomeTour(registered);
      setUser(nextUser);
      setIsAuthenticated(true);
      return { success: true };
    } catch (error) {
      if (registered) return { success: false, error: 'Account created. Please log in to finish setup.' };
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError' || error.name === 'TypeError')) {
        return { success: false, error: path === 'register'
          ? 'Could not confirm signup. Check your connection and try logging in before signing up again.'
          : 'Could not reach the account server. Check your connection and try again.' };
      }
      return { success: false, error: error instanceof Error ? error.message : 'Account server is unavailable.' };
    }
  }

  const login = async (userIdOrEmail: string, password: string) => {
    const trimmedId = userIdOrEmail.trim();
    if (!trimmedId || !password.trim()) {
      return { success: false, error: 'Please enter your User ID/username and password.' };
    }

    if (!accountServerConfigured && !localPreview) return { success:false, error:'The account server is not configured for this build.' };
    if (accountServerConfigured) {
      return signInWithServer('login', { identifier: trimmedId, password });
    }

    try {
      const accounts: any[] = JSON.parse(localStorage.getItem('genc_accounts') || '[]');
      const usernameMatch = accounts.find(
        (acc) =>
          (acc.user && (acc.user.id === trimmedId || acc.user.username.toLowerCase() === trimmedId.toLowerCase()))
      );
      const emailMatches = usernameMatch ? [] : accounts.filter(
        acc => acc.email?.toLowerCase() === trimmedId.toLowerCase()
      );
      if (emailMatches.length > 1) {
        return { success: false, error: 'This email is shared by multiple accounts. Sign in with your username.' };
      }
      const matched = usernameMatch ?? emailMatches[0];

      if (matched) {
        if (matched.password && matched.password !== password) {
          return { success: false, error: 'Incorrect password. Please try again or use Forgot Password.' };
        }
        if (matched.user) {
          setUser(loadLocalProfile(matched.user.id) ?? matched.user);
        }
      } else {
        return { success: false, error: 'No local account found. Please sign up first.' };
      }

      localStorage.setItem('genc_is_authenticated', 'true');
      setIsAuthenticated(true);
      playWinSound();
      return { success: true };
    } catch {
      return { success: false, error: 'Could not read the local account.' };
    }
  };

  const signup = async (username: string, email: string, password: string) => {
    const cleanUser = username.trim();
    const cleanEmail = email.trim();
    const cleanPass = password.trim();

    if (!cleanUser || !cleanEmail || !cleanPass) {
      return { success: false, error: 'Please enter username, email, and password.' };
    }
    if (!cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      return { success: false, error: 'Please provide a valid email address.' };
    }
    if (cleanPass.length < 4) {
      return { success: false, error: 'Password must be at least 4 characters long.' };
    }

    if (!accountServerConfigured && !localPreview) return { success:false, error:'The account server is not configured for this build.' };
    if (accountServerConfigured) {
      return signInWithServer('register', {
        username: cleanUser.toLowerCase().replace(/\s+/g, '_'),
        displayName: cleanUser,
        email: cleanEmail.toLowerCase(),
        password: cleanPass,
      });
    }

    const newUser: User = {
      id: `user-${Date.now()}`,
      username: cleanUser.toLowerCase().replace(/\s+/g, '_'),
      displayName: cleanUser,
      email: cleanEmail,
      photoUrl: '/avatars/default-1-panda.png',
      bio: 'New explorer in GenC Vibez ✨',
      coins: 200,
      xp: 20,
      level: 1,
      vipTier: null,
      auraType: null,
      auraColor: null,
      currentRoomId: null,
      onlineStatus: true,
      createdAt: 'Just now',
    };

    try {
      const accounts: any[] = JSON.parse(localStorage.getItem('genc_accounts') || '[]');
      if (accounts.some(acc => acc.user?.username.toLowerCase() === newUser.username)) {
        return { success: false, error: 'Username already registered.' };
      }
      accounts.push({
        username: cleanUser,
        email: cleanEmail,
        password: cleanPass,
        user: newUser,
      });
      localStorage.setItem('genc_accounts', JSON.stringify(accounts));
    } catch {
      return { success: false, error: 'Could not save the local account.' };
    }

    setShowWelcomeTour(true);
    setUser(newUser);
    localStorage.setItem('genc_user', JSON.stringify(newUser));
    localStorage.setItem('genc_is_authenticated', 'true');
    setIsAuthenticated(true);
    playWinSound();
    confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });

    return { success: true };
  };

  const logout = () => {
    if (accountServerConfigured) { setPosts([]); setServerGifts([]); }
    setPaidVip(null);
    setFriendBook({userId:'',friends:[]});
    setStatsById({});
    setServerInbox(undefined);
    localStorage.removeItem('genc_is_authenticated');
    localStorage.removeItem('genc_server_authenticated');
    sessionStorage.removeItem('genc_account_access_token');
    sessionStorage.removeItem('genc_arena_access_token');
    setShowWelcomeTour(false);
    setIsAuthenticated(false);
  };

  const activeCollection = user.collection && expireCollection(user.collection);

  return (
    <AuthContext.Provider
      value={{
        user: { ...user, collection: activeCollection, vipTier: displayVipTier },
        favoriteRoomIds,
        notifications,
        friends,
        transactions,
        posts,
        soundEnabled,
        toggleFavorite,
        giftCharmItem,
        receivedCharmItems: (accountServerConfigured ? serverGifts : loadCharmGifts()).filter(gift => gift.recipientId === user.id
          && activeCollection?.inlays.some(copy => copy.copyId === gift.id)),
        updateProfile,
        addCoins,
        customizeAura,
        showPaidVip,
        claimDailySpin,
        buyMysteryBox,
        revealScratchCard,
        toggleMute,
        markNotificationsAsRead,
        autoJoin,
        addFriend,
        removeFriend,
        createPost,
        likePost,
        commentOnPost,
        blockedProfiles,
        blockProfile,
        unblockProfile,
        isInteractionBlocked,
        getProfileStats, refreshStats,
        likeUserProfile,
        reportPost,
        isAuthenticated,
        showWelcomeTour, dismissWelcomeTour: () => setShowWelcomeTour(false),
        login,
        signup,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
