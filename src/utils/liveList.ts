import { useEffect, useState } from 'react';
import { accountServerConfigured, serverRequest } from './accountApi';

// Never keep a stale online indicator after a failed refresh.
export function useLiveList<T>(path: string) {
  const [snapshot, setSnapshot] = useState<{path: string; rows: T[]; error?: boolean}>();
  useEffect(() => {
    if (!accountServerConfigured || !path) return;
    let active = true;
    let busy = false;
    async function load() {
      if (busy) return;
      busy = true;
      try {
        const rows = await serverRequest<T[]>(path);
        if (active) setSnapshot({path, rows});
      } catch {
        if (active) setSnapshot({path, rows: [], error: true});
      } finally { busy = false; }
    }
    void load();
    const timer = window.setInterval(load, 8000);
    window.addEventListener('focus', load);
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', load); };
  }, [path]);
  return snapshot?.path === path ? snapshot : {path, rows: [] as T[], error: false};
}
