import type { Notification } from '../types';
import { serverRequest, serverSocket } from './accountApi';

interface ServerNotification {
  id: string;
  title: string;
  body: string;
  type: Notification['type'];
  createdAt: string;
  readStatus: boolean;
}

export function watchNotifications(onInbox: (items: Notification[]) => void) {
  const connection = serverSocket('/api/notifications/live');
  if (!connection) return;

  let socket: WebSocket;
  let retry: number | undefined;
  let delay = 1000;
  let disposed = false;
  let revision = 0;

  async function refresh() {
    const request = ++revision;
    try {
      const rows = await serverRequest<ServerNotification[]>('notifications');
      if (disposed || request !== revision) return;
      onInbox(rows.map(row => ({
        id: row.id, title: row.title, message: row.body, type: row.type,
        read: row.readStatus, time: 'New',
        createdAt: Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(row.createdAt) ? row.createdAt : row.createdAt + 'Z'),
      })));
    } catch {
      if (!disposed && request === revision && socket.readyState === WebSocket.OPEN) socket.close();
    }
  }

  function connect() {
    socket = new WebSocket(connection!.url);
    socket.onopen = () => socket.send(connection!.token);
    socket.onmessage = () => {
      delay = 1000;
      void refresh();
    };
    socket.onclose = event => {
      if (disposed || event.code === 1008) return;
      retry = window.setTimeout(connect, delay);
      delay = Math.min(delay * 2, 15000);
    };
  }

  connect();
  return () => {
    disposed = true;
    window.clearTimeout(retry);
    socket.close();
  };
}
