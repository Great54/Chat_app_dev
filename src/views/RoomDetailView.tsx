import { accountServerConfigured, serverRequest, serverSocket } from '../utils/accountApi';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { RoomMember, Message } from '../types';
import { INITIAL_ROOMS, INITIAL_MEMBERS, INITIAL_MESSAGES } from '../utils/storage';
import { useAuth } from '../contexts/AuthContext';
import { playMessageSound, playNotificationSound } from '../utils/sound';
import { ArrowLeft, Users, Send, Search } from 'lucide-react';
import ProfilePopupModal from '../components/ProfilePopupModal';
import BoardPostsSection from '../components/BoardPostsSection';
import NotificationsButton from '../components/NotificationsButton';
import HeaderPortrait from '../components/HeaderPortrait';
import CollectibleItem from '../components/CollectibleItem';
import { loadLocalProfile } from '../utils/localProfiles';
import { INLAYS } from '../utils/mysteryShop';
import { watchItemExpiry } from '../utils/watchItemExpiry';

interface RoomDetailViewProps {
  roomId: string;
  onBack: () => void;
  onOpenMessages: () => void;
  onOpenProfile: () => void;
  onOpenDm?: (user: { id: string; name: string; photoUrl?: string }) => void;
}

const SCENE_BY_ROOM: Record<string, string> = {
  'room-world': '/scenes/monument_park.jpg',
  'room-bts': '/scenes/heart_garden.jpg',
  'room-games': '/scenes/city_park.jpg',
};

export default function RoomDetailView({ roomId, onBack, onOpenDm, onOpenMessages, onOpenProfile }: RoomDetailViewProps) {
  const { user, isInteractionBlocked } = useAuth();
  const room = INITIAL_ROOMS.find((r) => r.id === roomId) || INITIAL_ROOMS[0];

  const [activeTab, setActiveTab] = useState<'chat' | 'posts'>('chat');
  const scene = SCENE_BY_ROOM[roomId] ?? SCENE_BY_ROOM['room-world'];
  const photo = user.photoUrl?.replace(/^\/public\//, '/');
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');

  const [members, setMembers] = useState<RoomMember[]>(() => {
    const list = accountServerConfigured ? [] : INITIAL_MEMBERS[roomId] || INITIAL_MEMBERS['room-world'];
    return [
      {
        userId: user.id,
        username: user.username,
        displayName: user.displayName,
        photoUrl: user.photoUrl,
        level: user.level,
        vipTier: user.vipTier,
        auraColor: user.auraColor,
        auraType: user.auraType,
        x: 48,
        y: 68,
        isSelf: true,
      },
      ...list,
    ];
  });

  const [profileRevision, refreshProfiles] = useState(0);
  const memberCollections = useMemo(() => members.map(member => ({
    id: member.userId,
    collection: member.isSelf ? user.collection : loadLocalProfile(member.userId)?.collection,
  })), [members, user.collection, profileRevision]);
  const nextGuestItemExpiry = Math.min(...memberCollections
    .filter(member => member.id !== user.id)
    .flatMap(member => member.collection?.inlays.map(item => item.expiresAt) ?? []));

  useEffect(() => {
    const refresh = () => refreshProfiles(revision => revision + 1);
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  useEffect(() => watchItemExpiry(nextGuestItemExpiry, () => {
    refreshProfiles(revision => revision + 1);
  }), [nextGuestItemExpiry]);

  // Keep self member's photoUrl, displayName, and vipTier updated when user updates their profile
  useEffect(() => {
    setMembers((prev) =>
      prev.map((m) =>
        m.isSelf
          ? {
              ...m,
              photoUrl: user.photoUrl,
              displayName: user.displayName,
              vipTier: user.vipTier,
            }
          : m
      )
    );
  }, [user.photoUrl, user.displayName, user.vipTier]);

  const [messages, setMessages] = useState<Message[]>(() => {
    if (accountServerConfigured) return [];
    return INITIAL_MESSAGES[roomId] || INITIAL_MESSAGES['room-world'];
  });

  const [liveRoom, setLiveRoom] = useState<string>();
  const [chatError, setChatError] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!accountServerConfigured) return;
    let disposed = false;
    let joined: string | undefined;
    let socket: WebSocket | undefined;
    let reconnect: number | undefined;
    const mergeMessages = (incoming: Message[]) => setMessages(previous => {
      const merged = new Map([...previous, ...incoming].map(item => [item.id, item]));
      return [...merged.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(-200);
    });
    async function prepare() {
      try {
        const rooms = await serverRequest<{ id: string; roomName: string }[]>('rooms');
        const remote = rooms.find(item => item.roomName === room.roomName);
        if (!remote) throw new Error('This room is not available on the server.');
        if (disposed) return;
        await serverRequest(`rooms/${remote.id}/join`, {});
        if (disposed) return;
        joined = remote.id;
        connect(remote.id);
      } catch (error) {
        if (!disposed) setChatError(error instanceof Error ? error.message : 'Could not join live chat.');
      }
    }
    let rosterRevision = 0;
    async function refreshRoster(id: string) {
      const revision = ++rosterRevision;
      const roster = await serverRequest<{ userId: string; username: string; displayName: string; profilePhoto?: string }[]>(
        `rooms/${id}/members`,
      );
      if (disposed || revision !== rosterRevision) return;
      setMembers(previous => [
        ...previous.filter(member => member.isSelf),
        ...roster.filter(member => member.userId !== user.id).map((member, index) => ({
          ...member, photoUrl: member.profilePhoto ?? '/avatars/default-1-panda.png',
          level: 0, x: 12 + (index * 27) % 76, y: 12 + (index * 19) % 74,
        })),
      ]);
    }
    function connect(id: string) {
      const config = serverSocket(`/ws/room/${id}`);
      if (!config) {
        setChatError('Sign in again to connect to live chat.');
        return;
      }
      socket = new WebSocket(config.url);
      socket.onopen = () => socket?.send(config.token);
      socket.onmessage = async event => {
        if (disposed) return;
        const packet = JSON.parse(event.data);
        if (packet.type === 'new_message') {
          mergeMessages([packet.message]);
          if (packet.message.senderId !== user.id) playMessageSound();
        } else if (packet.type === 'user_joined' || packet.type === 'user_left') {
          void refreshRoster(id).catch(() => undefined);
        } else if (packet.type === 'ready') {
          void refreshRoster(id).catch(() => undefined);
          try {
            const history = await serverRequest<Message[]>(`messages/${id}`);
            if (!disposed) {
              mergeMessages(history);
              setChatError('');
              setLiveRoom(id);
            }
          } catch {
            if (!disposed) setChatError('Could not load chat history.');
          }
        }
      };
      socket.onclose = event => {
        if (disposed) return;
        setLiveRoom(undefined);
        setChatError(event.code === 1008 ? 'Sign in and rejoin the room to chat.' : 'Live chat disconnected. Reconnecting…');
        if (event.code !== 1008) reconnect = window.setTimeout(() => connect(id), 2000);
      };
    }
    void prepare();
    return () => {
      disposed = true;
      window.clearTimeout(reconnect);
      socket?.close();
      if (joined) void serverRequest(`rooms/${joined}/leave`, {}).catch(() => undefined);
    };
  }, [room.roomName, user.id]);

  const [inputText, setInputText] = useState('');
  const [selectedProfile, setSelectedProfile] = useState<(RoomMember & { id: string }) | null>(null);
  const [targetBeacon, setTargetBeacon] = useState<{ x: number; y: number } | null>(null);
  const roomRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const messageListRef = useRef<HTMLDivElement>(null);
  const beaconTimer = useRef<number>();

  useEffect(() => {
    const viewport = window.visualViewport;
    const element = roomRef.current;
    if (!viewport || !element) return;

    const updateHeight = () => {
      element.style.height = `${viewport.height}px`;
      const log = messageListRef.current;
      if (log) log.scrollTop = log.scrollHeight;
    };
    updateHeight();
    viewport.addEventListener('resize', updateHeight);
    return () => viewport.removeEventListener('resize', updateHeight);
  }, []);

  useEffect(() => {
    const log = messageListRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [activeTab, messages]);

  useEffect(() => () => window.clearTimeout(beaconTimer.current), []);

  const handleCanvasClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;

    setTargetBeacon({ x, y });
    window.clearTimeout(beaconTimer.current);
    beaconTimer.current = window.setTimeout(() => setTargetBeacon(null), 1700);
    setMembers((previous) => previous.map((member) => member.isSelf ? { ...member, x, y } : member));
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputText.trim()) return;

    const text = inputText.trim();
    if (accountServerConfigured) {
      if (!liveRoom || sending) return;
      setSending(true);
      try {
        const message = await serverRequest<Message>(`messages/${liveRoom}`, { messageText: text });
        setMessages(previous => previous.some(item => item.id === message.id) ? previous : [...previous, message]);
        setInputText('');
        setChatError('');
      } catch (error) {
        setChatError(error instanceof Error ? error.message : 'Could not send the message.');
      } finally {
        setSending(false);
      }
      return;
    }
    setInputText('');

    const newMsg: Message = {
      id: `m-${Date.now()}`,
      roomId,
      senderId: user.id,
      senderName: user.displayName,
      senderPhoto: user.photoUrl,
      senderVipTier: user.vipTier,
      messageText: text,
      createdAt: 'Just now',
    };

    setMessages((prev) => [...prev, newMsg]);
    playMessageSound();

    // Friendly reply from a room member
    setTimeout(() => {
      const otherMembers = members.filter((m) => !m.isSelf);
      if (otherMembers.length === 0) return;
      const responder = otherMembers[Math.floor(Math.random() * otherMembers.length)];

      const replies = [
        `Totally agree with you @${user.displayName}! 🙌`,
        `Loving the park vibez here in ${room.roomName}! ☀️`,
        `Awesome energy in the room! ✨`,
        `Welcome to the lounge @${user.displayName}!`,
        `Great seeing you here! 🌟`,
      ];
      const replyText = replies[Math.floor(Math.random() * replies.length)];

      const botMsg: Message = {
        id: `m-bot-${Date.now()}`,
        roomId,
        senderId: responder.userId,
        senderName: responder.displayName,
        senderPhoto: responder.photoUrl,
        senderVipTier: responder.vipTier,
        messageText: replyText,
        createdAt: 'Just now',
      };
      setMessages((prev) => [...prev, botMsg]);
      playNotificationSound();
    }, 1800);
  };

  return (
    <div ref={roomRef} className="room-screen">
      <header className="relative z-30 flex shrink-0 flex-wrap items-center gap-1.5">
        <button type="button" onClick={onBack} aria-label="Return to Rooms"
          className="grid size-9 shrink-0 place-items-center rounded-full bg-white text-violet-900 shadow-sm hover:bg-violet-100">
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <h1 className="room-header__name min-w-0 flex flex-1 items-center gap-1">
          <HeaderPortrait icon="room" className="shrink-0" /><span className="line-clamp-2">{room.roomName}</span>
        </h1>
        <p aria-label={`${members.length} of ${room.maxCapacity} members`}
          className="flex shrink-0 items-center gap-1 text-xs font-bold text-slate-700">
          <Users size={14} className="text-violet-700" aria-hidden="true" />
          <span>{members.length}/{room.maxCapacity}</span>
        </p>
        <div className="room-header__actions flex shrink-0 items-center gap-1.5">
          <NotificationsButton />
          <button type="button" className="app-header__action app-header__action--messages" onClick={onOpenMessages}
            aria-label="Private messages"><HeaderPortrait icon="messages" /></button>
          <button type="button" className="app-header__action app-header__action--profile" onClick={onOpenProfile}
            aria-label="My Profile">
            {photo ? <img src={photo} alt="" /> : <HeaderPortrait icon="profile" />}
          </button>
        </div>
      </header>

      <div className="room-screen__panes">
        <section aria-label={activeTab === 'chat' ? 'Room chat' : 'Room posts'}
          className={`flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border ${activeTab === 'chat' ? 'room-chat--dark' : 'border-violet-100 bg-white'}`}>
          <div className="room-chat__toolbar grid shrink-0 grid-cols-2 gap-1.5 border-b border-violet-100 bg-violet-50 p-1">
            <button type="button" onClick={() => setActiveTab('chat')} aria-pressed={activeTab === 'chat'}
              className="room-chat__tab flex items-center justify-center gap-1.5 rounded-lg bg-white/45 px-2 py-1.5 text-violet-900 aria-pressed:bg-white aria-pressed:shadow-sm">
              <HeaderPortrait icon="chat" /> Chat
            </button>
            <button type="button" onClick={() => setActiveTab('posts')} aria-pressed={activeTab === 'posts'}
              className="room-chat__tab flex items-center justify-center gap-1.5 rounded-lg bg-white/45 px-2 py-1.5 text-violet-900 aria-pressed:bg-white aria-pressed:shadow-sm">
              <HeaderPortrait icon="board" /> Board
            </button>
          </div>
          {activeTab === 'chat' && chatError && <p role="status" className="px-3 py-1 text-xs text-rose-200">{chatError}</p>}
          {activeTab === 'chat' && searchOpen && <input type="search" aria-label="Search messages" value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="room-chat__input mx-2 mt-1 rounded-lg px-3 py-1.5 text-base" placeholder="Search messages…" />}
          {activeTab === 'chat' ? (
            <div ref={messageListRef} role="log" aria-label="Chat messages"
              className="min-h-0 flex-1 divide-y divide-white/10 overflow-y-auto overscroll-contain">
              {messages.filter(message =>
                !isInteractionBlocked(message.senderId) &&
                `${message.senderName} ${message.messageText}`.toLowerCase().includes(search.trim().toLowerCase())
              ).map((message) => {
                const isMine = message.senderId === user.id;
                return (
                  <div key={message.id} className="room-chat__line" data-own-message={isMine}>
                    <img src={message.senderPhoto?.replace(/^\/public\//, '/')} alt=""
                      className="size-7 rounded-lg bg-white/10 object-cover" />
                    <div className="min-w-0">
                      <span className="room-chat__sender block [overflow-wrap:anywhere] text-xs font-extrabold leading-snug">
                        {message.senderName}
                      </span>
                      <span className="sr-only">{message.createdAt}</span>
                    </div>
                    <p className="room-chat__message min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-snug">
                      {message.messageText}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
              <BoardPostsSection roomId={roomId} roomName={room.roomName} onOpenDm={onOpenDm} />
            </div>
          )}


        </section>

        <div ref={canvasRef} onClick={handleCanvasClick} aria-label="Room avatars"
          className="room-scene relative overflow-hidden rounded-2xl bg-violet-100 bg-cover bg-center select-none"
          style={{ backgroundImage: `url(${scene})` }}>
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/20 to-transparent" />
          {targetBeacon && (
            <span aria-hidden="true" className="pointer-events-none absolute z-10 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_12px_5px_#8b5cf6]"
              style={{ left: `${targetBeacon.x}%`, top: `${targetBeacon.y}%` }} />
          )}
          {members.map((member, index) => {
            const collection = memberCollections[index].collection;
            const featured = collection?.featuredCharm;
            const item = featured ? collection.charmInlays[featured] : undefined;
            return (
            <button key={member.userId} type="button"
              aria-label={member.isSelf ? 'Open your profile' : `Open profile for ${member.displayName}`}
              aria-description={item ? `Highlighted item: ${INLAYS[item].name}` : undefined}
              data-highlighted-item={item}
              onClick={(event) => {
                event.stopPropagation();
                setSelectedProfile({ ...member, id: member.userId });
              }}
              style={{
                left: `clamp(var(--avatar-radius), ${member.x}%, 100% - var(--avatar-radius) - var(--avatar-item-overhang))`,
                top: `clamp(var(--avatar-radius), ${member.y}%, 100% - var(--avatar-radius) - var(--avatar-item-overhang))`,
              }}
              className={`room-scene__avatar group rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500 ${member.isSelf ? 'z-20' : 'z-10'}`}>
              <img src={member.photoUrl?.replace(/^\/public\//, '/')} alt=""
                className="block size-full rounded-xl object-cover motion-safe:transition-transform motion-safe:group-hover:scale-105" />
              {item && <CollectibleItem id={item} className="room-scene__item" />}
            </button>
            );
          })}
        </div>
      </div>

      {activeTab === 'chat' && (
        <form onSubmit={handleSendMessage} className="room-chat--dark flex min-w-0 shrink-0 items-center gap-2 rounded-2xl border p-1.5">
                <button type="button" aria-label="Search room messages" aria-expanded={searchOpen}
                  onClick={() => { setSearchOpen(!searchOpen); setSearch(''); }}
                  className="grid size-9 shrink-0 place-items-center rounded-lg text-sky-200 hover:bg-white/10">
                  <Search size={17} aria-hidden="true" />
                </button>
                <input type="text" aria-label="Room message" placeholder="Write a message…" value={inputText}
                  onChange={(event) => setInputText(event.target.value)}
                  className="room-chat__input h-10 min-w-0 flex-1 rounded-xl px-3 text-base placeholder:text-sm" />
                <button type="submit" aria-label="Send message" disabled={!inputText.trim() || (accountServerConfigured && (!liveRoom || sending))}
                  className="grid size-10 shrink-0 place-items-center rounded-xl bg-violet-700 text-white disabled:opacity-40">
                  <Send size={17} aria-hidden="true" />
                </button>
        </form>
      )}

      <ProfilePopupModal isOpen={!!selectedProfile} onClose={() => setSelectedProfile(null)}
        targetUser={selectedProfile} onOpenDm={onOpenDm} />
    </div>
  );
}
