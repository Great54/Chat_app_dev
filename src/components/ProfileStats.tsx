import { Heart, Plus, Users } from 'lucide-react';

interface Props {
  likes: number;
  friends: number;
  liked?: boolean;
  onLike?: () => void;
  onAdd?: () => void;
}

export default function ProfileStats({ likes, friends, liked, onLike, onAdd }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Profile stats">
      <div className="flex min-h-10 items-center gap-2 rounded-xl bg-pink-50 px-3 text-sm font-semibold text-pink-900">
        {onLike ? <button type="button" onClick={onLike} aria-label={liked ? 'Profile liked' : 'Like profile'}
          aria-pressed={liked} disabled={liked} className="grid size-8 place-items-center rounded-lg hover:bg-pink-100">
          <Heart size={19} aria-hidden="true" fill={liked ? 'currentColor' : 'none'} />
        </button> : <Heart size={17} aria-hidden="true" />}
        <span>{likes} {likes === 1 ? 'like' : 'likes'}</span>
      </div>
      <div className="flex min-h-10 items-center gap-2 rounded-xl bg-violet-50 px-3 text-sm font-semibold text-violet-900">
        {onAdd ? <button type="button" onClick={onAdd} aria-label="Add friend"
          className="grid size-8 place-items-center rounded-lg hover:bg-violet-100">
          <Plus size={20} aria-hidden="true" />
        </button> : <Users size={17} aria-hidden="true" />}
        <span>{friends} {friends === 1 ? 'friend' : 'friends'}</span>
      </div>
    </div>
  );
}
