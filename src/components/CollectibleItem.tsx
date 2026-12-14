import type { InlayId } from '../utils/mysteryShop';

const positions: Partial<Record<InlayId, string>> = {
  moon: '0% 0%',
  star: '33.333% 0%',
  sun: '66.667% 0%',
  rose: '100% 0%',
  crown: '0% 100%',
  heart: '33.333% 100%',
  brightHeart: '66.667% 100%',
  yellowHeart: '100% 100%',
};

export default function CollectibleItem({ id, className = '' }: { id: InlayId; className?: string }) {
  const position = positions[id];
  if (!position) {
    return <img src={`/shop/chest-rewards/${id}.png`} alt="" className={`inline-block shrink-0 object-contain ${className}`} />;
  }

  return (
    <span aria-hidden="true" className={`item-portrait inline-block shrink-0 ${className}`}
      style={{ backgroundPosition: position }} />
  );
}
