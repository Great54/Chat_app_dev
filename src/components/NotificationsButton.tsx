import { useState } from 'react';
import HeaderPortrait from './HeaderPortrait';
import { useAuth } from '../contexts/AuthContext';
import NotificationsModal from './NotificationsModal';

export default function NotificationsButton() {
  const { notifications } = useAuth();
  const [open, setOpen] = useState(false);
  const unread = notifications.filter(notification => !notification.read).length;

  return (
    <>
      <button type="button" className="app-header__action app-header__action--notifications"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} onClick={() => setOpen(true)}>
        <HeaderPortrait icon="notifications" />
        {unread > 0 && <span className="app-header__badge" aria-hidden="true">{unread}</span>}
      </button>
      <NotificationsModal isOpen={open} onClose={() => setOpen(false)} />
    </>
  );
}
