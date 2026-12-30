import {useResumeChoice} from './utils/resume';
import type { Room } from './types';
import React, { useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import Navbar from './components/Navbar';
import PrivateMessages, { type MessageRecipient } from './components/PrivateMessages';
import TabBar, { TabType } from './components/TabBar';
import RoomsView from './views/RoomsView';
import RoomDetailView from './views/RoomDetailView';
import RoomWelcomeDialog from './components/RoomWelcomeDialog';
import { INITIAL_ROOMS } from './utils/storage';
import { playRoomEnterSound } from './utils/sound';
import LeaderboardView from './views/LeaderboardView';
import GamingView from './views/GamingView';
import ShopView from './views/ShopView';
import ProfileView from './views/ProfileView';
import AuthView from './views/AuthView';
import WelcomeTour from './components/WelcomeTour';
import NotificationPopups from './components/NotificationPopups';

function AppInner() {
  const { isAuthenticated, user } = useAuth();
  return isAuthenticated ? <AuthenticatedApp key={user.id} /> : <AuthView />;
}

function AuthenticatedApp() {
  const { user, isInteractionBlocked, showWelcomeTour, dismissWelcomeTour } = useAuth();
  const invite = new URLSearchParams(location.search).has('match');
  const [activeTab,setActiveTab]=useResumeChoice<TabType>('main',['rooms','gaming','shop','profile','leaderboard'],'rooms',invite&&!showWelcomeTour?'gaming':undefined);
  const [activeRoomId,setActiveRoomId]=useResumeChoice('room',['',...INITIAL_ROOMS.map(room=>room.id)],'',invite?'':undefined);
  const [pendingRoom, setPendingRoom] = useState<Room | undefined>();
  const [privateMessagesOpen, setPrivateMessagesOpen] = useState(false);
  const [dmRecipient, setDmRecipient] = useState<MessageRecipient | null>(null);

  const isLight = activeTab === 'rooms' || activeTab === 'shop' || activeTab === 'profile' || Boolean(activeRoomId);

  const handleSelectRoom = (id: string) => setPendingRoom(INITIAL_ROOMS.find(room => room.id === id));

  const handleLeaveRoom = () => {
    setActiveRoomId('');
  };

  const handleOpenDm = (recipient?: MessageRecipient) => {
    if (recipient && (recipient.id === user.id || isInteractionBlocked(recipient.id))) return;
    setDmRecipient(recipient ?? null);
    setPrivateMessagesOpen(true);
  };

  const handleTabChange = (tab: TabType) => {
    setActiveRoomId('');
    setActiveTab(tab);
  };

  return (
    <div
      data-section={activeRoomId ? 'room' : activeTab}
      className={`${activeRoomId ? 'overflow-hidden' : 'min-h-screen'} flex flex-col font-sans transition-colors duration-300 selection:bg-purple-500 selection:text-white ${
        isLight ? 'app-section-light text-slate-800' : 'bg-[#0c0c12] text-white'
      }`}
    >
      {!activeRoomId && <Navbar onOpenProfile={() => handleTabChange('profile')} isLight={isLight} onOpenMessages={() => handleOpenDm()} />}

      <main className={`mx-auto w-full max-w-6xl ${activeRoomId ? 'min-h-0' : 'flex-1 px-4 py-4 sm:py-6'}`}>
        {activeRoomId ? (
          <RoomDetailView key={activeRoomId} roomId={activeRoomId} onBack={handleLeaveRoom} onOpenProfile={() => handleTabChange('profile')} onOpenDm={handleOpenDm} onOpenMessages={() => handleOpenDm()} />
        ) : (
          <div className="animate-fadeIn">
            {activeTab === 'rooms' && <RoomsView onSelectRoom={setPendingRoom} />}
            {activeTab === 'leaderboard' && <LeaderboardView onOpenDm={handleOpenDm} />}
            {activeTab === 'gaming' && <GamingView onSelectRoom={handleSelectRoom} />}
            {activeTab === 'shop' && <ShopView />}
            {activeTab === 'profile' && (
              <ProfileView
                onOpenShop={() => handleTabChange('shop')}
                onOpenDm={handleOpenDm}
              />
            )}
          </div>
        )}
      </main>

      <NotificationPopups />

      {showWelcomeTour && (
        <WelcomeTour onNavigate={handleTabChange}
          onClose={() => {handleTabChange(invite?'gaming':'rooms');dismissWelcomeTour();window.scrollTo(0,0)}} />
      )}

      {pendingRoom && <RoomWelcomeDialog key={pendingRoom.id} room={pendingRoom}
        onClose={() => setPendingRoom(undefined)}
        onEnter={() => {
          setActiveRoomId(pendingRoom.id);
          setPendingRoom(undefined);
          playRoomEnterSound();
        }} />}

      <PrivateMessages isOpen={privateMessagesOpen} recipient={dmRecipient}
        onSelect={setDmRecipient} onClose={() => setPrivateMessagesOpen(false)} />

      {!activeRoomId && (
        <TabBar activeTab={activeTab} onTabChange={handleTabChange} isLight={isLight} />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppInner />
    </AuthProvider>
  );
}
