import { accountServerConfigured } from './accountApi';
import type { User } from '../types';
import { applyCharmGifts, loadCharmGifts } from './charmItemGifts';
import { migrateCollection } from './mysteryShop';

function legacyItemStart() {
  const key = 'genc_item_expiry_started';
  const saved = localStorage.getItem(key);
  if (saved && Number.isFinite(Number(saved))) return Number(saved);
  const started = Date.now();
  localStorage.setItem(key, String(started));
  return started;
}

const PROFILE_PREFIX = 'genc_profile:';

export function readLocalUser(saved: string): User {
  const profile: User = JSON.parse(saved);
  if (accountServerConfigured && localStorage.getItem('genc_imported_v1:' + profile.id)) {
    delete profile.collection;
    return profile;
  }
  if (profile.collection) profile.collection = migrateCollection(profile.collection, legacyItemStart());
  return applyCharmGifts(profile, loadCharmGifts());
}

export function loadLocalProfile(id: string): User | undefined {
  const saved = localStorage.getItem(PROFILE_PREFIX + id);
  return saved ? readLocalUser(saved) : undefined;
}

export function saveLocalProfile(user: User) {
  const profile = JSON.stringify(accountServerConfigured
    ? { ...user, collection: undefined, charmGiftCursor: undefined } : user);
  localStorage.setItem(PROFILE_PREFIX + user.id, profile);
  localStorage.setItem('genc_user', profile);
}

export function listLocalProfiles(): User[] {
  const profiles: User[] = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith(PROFILE_PREFIX)) continue;
    const profile = loadLocalProfile(key.slice(PROFILE_PREFIX.length));
    if (profile) profiles.push(profile);
  }
  return profiles;
}
