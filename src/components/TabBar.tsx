import { ChartNoAxesColumnIncreasing, Fingerprint, Gem, Joystick, Orbit } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

const TABS = [
  { id: 'rooms', label: 'Rooms', Icon: Orbit },
  { id: 'leaderboard', label: 'Leaderboard', Icon: ChartNoAxesColumnIncreasing },
  { id: 'gaming', label: 'Gaming', Icon: Joystick },
  { id: 'shop', label: 'Shop', Icon: Gem },
  { id: 'profile', label: 'Profile', Icon: Fingerprint },
] as const;

export type TabType = (typeof TABS)[number]['id'];

interface TabBarProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
  isLight?: boolean;
}

export default function TabBar({ activeTab, onTabChange, isLight = false }: TabBarProps) {
  const { user } = useAuth();
  const photoUrl = user.photoUrl?.replace(/^\/public\//, '/');

  return (
    <nav aria-label="Main navigation" className={`main-dock ${isLight ? 'main-dock--light' : ''}`}>
      <div className="main-dock__tray">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            data-destination={id}
            aria-current={activeTab === id ? 'page' : undefined}
            onClick={() => onTabChange(id)}
            className="main-dock__tab"
          >
            <span className="main-dock__icon" aria-hidden="true">
              {id === 'profile' && photoUrl ? <img src={photoUrl} alt="" /> : <Icon size={19} strokeWidth={2.15} />}
            </span>
            <span className="main-dock__label">{label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
