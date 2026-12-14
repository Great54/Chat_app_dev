import { useState } from 'react';

export interface DuelPlayer {
  name: string;
  photoUrl?: string;
}

export default function DuelAvatar({ player, className = '' }: { player: DuelPlayer; className?: string }) {
  const [failedPhoto, setFailedPhoto] = useState<string>();
  const initials = player.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  const photo = player.photoUrl?.replace(/^\/public\//, '/');

  return (
    <span aria-hidden="true" className={`duel-avatar ${className}`}>
      <span className="absolute inset-0 grid place-items-center">{initials}</span>
      {photo && failedPhoto !== photo && <img src={photo} alt="" onError={() => setFailedPhoto(photo)}
        className="absolute inset-0 h-full w-full rounded-full object-cover" />}
    </span>
  );
}
