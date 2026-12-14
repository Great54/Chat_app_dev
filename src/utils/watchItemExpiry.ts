export function watchItemExpiry(expiresAt: number, refresh: () => void) {
  if (!Number.isFinite(expiresAt)) return;

  let timer: number;
  const schedule = () => {
    window.clearTimeout(timer);
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) {
      refresh();
    } else {
      timer = window.setTimeout(schedule, Math.min(remaining, 2_147_483_647));
    }
  };

  schedule();
  document.addEventListener('visibilitychange', schedule);
  window.addEventListener('pageshow', schedule);
  window.addEventListener('focus', schedule);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', schedule);
    window.removeEventListener('pageshow', schedule);
    window.removeEventListener('focus', schedule);
  };
}
