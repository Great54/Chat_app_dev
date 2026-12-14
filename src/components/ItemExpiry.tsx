import { useEffect, useState } from 'react';
import { watchItemExpiry } from '../utils/watchItemExpiry';

export default function ItemExpiry({ expiresAt }: { expiresAt: number }) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const refresh = () => setNow(Date.now());
    refresh();
    const timer = window.setInterval(refresh, 1000);
    const stopWatching = watchItemExpiry(expiresAt, () => {
      refresh();
      window.clearInterval(timer);
    });
    return () => {
      window.clearInterval(timer);
      stopWatching?.();
    };
  }, [expiresAt]);

  if (expiresAt <= Math.max(now, Date.now())) return null;
  const total = Math.ceil((expiresAt - now) / 1000);
  const seconds = String(total % 60).padStart(2, '0');
  const minutes = String(Math.floor(total / 60) % 60).padStart(2, '0');
  const hours = String(Math.floor(total / 3600)).padStart(2, '0');

  return <span className="whitespace-nowrap text-xs font-medium tabular-nums text-slate-600">
    {hours}:{minutes}:{seconds} left
  </span>;
}
