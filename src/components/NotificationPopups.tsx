import { useEffect, useRef, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type { Notification } from '../types';

export default function NotificationPopups() {
  const { notifications } = useAuth();
  const seen = useRef(new Set(notifications.map(item => item.id)));
  const openedAt = useRef(Date.now());
  const [queue, setQueue] = useState<Notification[]>([]);
  const current = queue[0];

  useEffect(() => {
    const active = document.visibilityState === 'visible';
    const recent: Notification[] = [];
    for (const item of notifications) {
      if (!seen.current.has(item.id) && active && !item.read && (item.createdAt ?? 0) >= openedAt.current) {
        recent.push(item);
      }
      seen.current.add(item.id);
    }
    if (recent.length) setQueue(previous => [...previous, ...recent.reverse()].slice(-8));
  }, [notifications]);

  useEffect(() => {
    if (!current) return;
    const timer = window.setTimeout(() => setQueue(items => items.slice(1)), 6000);
    return () => window.clearTimeout(timer);
  }, [current]);

  if (!current) return null;
  return (
    <div className="pointer-events-none fixed inset-x-3 top-[calc(env(safe-area-inset-top)+.75rem)] z-[100] flex justify-center">
      <div role="status" className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border border-violet-200 bg-white p-3 text-slate-900 shadow-xl">
        <Bell aria-hidden="true" size={20} className="mt-1 shrink-0 text-violet-700" />
        <div className="min-w-0 flex-1 break-words">
          <p className="text-sm font-bold">{current.title}</p>
          <p className="line-clamp-3 text-sm text-slate-600">{current.message}</p>
        </div>
        <button type="button" onClick={() => setQueue(items => items.slice(1))}
          aria-label="Dismiss notification popup" className="rounded-lg p-2 hover:bg-violet-100"><X size={17} /></button>
      </div>
    </div>
  );
}
