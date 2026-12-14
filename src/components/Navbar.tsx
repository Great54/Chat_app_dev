import { MEMBERSHIP_NAMES } from '../utils/membershipNames';
import { useState } from 'react';
import { Crown, Volume2, VolumeX } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import HeaderPortrait from './HeaderPortrait';
import NotificationsButton from './NotificationsButton';
import VipShopModal from './VipShopModal';

interface NavbarProps {
  onOpenProfile: () => void;
  onOpenMessages: () => void;
  isLight?: boolean;
}

export default function Navbar({ onOpenProfile, onOpenMessages, isLight = false }: NavbarProps) {
  const { user, soundEnabled, toggleMute } = useAuth();
  const [vipModalOpen, setVipModalOpen] = useState(false);
  const photoUrl = user.photoUrl?.replace(/^\/public\//, '/');

  return (
    <>
      <header className={`app-header ${isLight ? 'app-header--light' : ''}`}>
        <div className="app-header__inner">
          <div className="app-header__brand">
            <img className="app-header__mark" src="/brand/genc-vibez-3d.png" alt="" width={40} height={40} />
            <span className="app-header__wordmark">GenC Vibez</span>
          </div>

          <div className="app-header__actions">
            <button type="button" className="app-header__action app-header__action--vip"
              onClick={() => setVipModalOpen(true)} aria-label="Memberships"
              title={user.vipTier ? MEMBERSHIP_NAMES[user.vipTier] : 'Memberships coming soon'}>
              <Crown size={18} aria-hidden="true" />
            </button>

            <button type="button" className="app-header__action app-header__action--sound"
              onClick={toggleMute} aria-label={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}>
              {soundEnabled ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}
            </button>

            <NotificationsButton />

            <button type="button" className="app-header__action app-header__action--messages"
              onClick={onOpenMessages} aria-label="Private messages">
              <HeaderPortrait icon="messages" />
            </button>

            <button type="button" className="app-header__action app-header__action--profile"
              onClick={onOpenProfile} aria-label="Open my profile">
              {photoUrl ? <img src={photoUrl} alt="" /> : <HeaderPortrait icon="profile" />}
            </button>
          </div>
        </div>
      </header>

      <VipShopModal isOpen={vipModalOpen} onClose={() => setVipModalOpen(false)} />
    </>
  );
}
