import { useEffect, useState } from 'react';
import type { Post, User } from '../types';
import { accountServerConfigured, serverRequest } from './accountApi';
import { loadCharmGifts } from './charmItemGifts';
import type { Collection } from './mysteryShop';

export const messagePrefix = 'genc_private_message:';

export async function importDeviceData(uid: string, saved: User | undefined, token: string) {
  const marker = 'genc_imported_v1:' + uid;
  if (localStorage.getItem(marker)) return;
  const gifts = loadCharmGifts().filter(g => g.senderId === uid || g.recipientId === uid);
  const messages = Object.keys(localStorage).filter(key => key.startsWith(messagePrefix))
    .map(key => JSON.parse(localStorage.getItem(key) ?? 'null'))
    .filter(m => (m?.from?.id === uid || m?.to?.id === uid)
      && !/^(user-[a-z]|friend-)/.test(m.from.id) && !/^(user-[a-z]|friend-)/.test(m.to.id));
  const posts: Post[] = JSON.parse(localStorage.getItem('genc_posts') ?? '[]');
  const mine = posts.filter(p => !/^user-[a-z]/.test(p.authorId)
    && (p.authorId === uid || p.comments.some(c => c.authorId === uid)))
    .map(p=>({...p,comments:p.comments.filter(c=>!c.id.startsWith('bot-c-') && !/^user-[a-z]/.test(c.authorId))}));
  if (saved?.collection || messages.length || gifts.length || mine.length) {
    await serverRequest('device-import', { collection: saved?.collection, gifts, messages, posts: mine }, token);
  }
  // Shared devices may still have other accounts awaiting their first sign-in.
  localStorage.setItem(marker, '1');
}

export function usePublicEquipment(ids: string[]) {
  const [equipment, setEquipment] = useState<Record<string, Collection>>({});
  const key = ids.join(',');
  useEffect(() => {
    if (!accountServerConfigured || !key) return;
    let active = true;
    async function refresh() {
      const rows = await Promise.all(key.split(',').map(async id => {
        const collection = await serverRequest<Collection>('equipment/' + encodeURIComponent(id)).catch(() => undefined);
        return [id, collection];
      }));
      if (active) setEquipment(Object.fromEntries(rows));
    }
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    return () => { active = false; clearInterval(timer); };
  }, [key]);
  return equipment;
}
