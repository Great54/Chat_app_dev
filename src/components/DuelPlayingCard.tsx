import type { CSSProperties } from 'react';

const SUITS = [
  { name: 'spades', symbol: '♠︎', red: false },
  { name: 'hearts', symbol: '♥︎', red: true },
  { name: 'diamonds', symbol: '♦︎', red: true },
  { name: 'clubs', symbol: '♣︎', red: false },
];

const RANKS: Record<number, { short: string; name: string }> = {
  11: { short: 'J', name: 'Jack' },
  12: { short: 'Q', name: 'Queen' },
  13: { short: 'K', name: 'King' },
  14: { short: 'A', name: 'Ace' },
};

export function DuelCardBack() {
  return <span aria-hidden="true" className="duel-card-back" />;
}

export default function DuelPlayingCard({ value, revealing }: { value: number; revealing: boolean }) {
  const rank = (value % 13) + 2;
  const suit = SUITS[Math.floor(value / 13)];
  const rankLabel = RANKS[rank]?.short ?? rank;
  const isCourt = rank >= 11 && rank <= 13;

  return (
    <div role="img" aria-label={revealing ? 'Face-down card' : `${RANKS[rank]?.name ?? rank} of ${suit.name}`}
      className={`duel-card-revealer ${revealing ? 'duel-card-revealer--turning' : ''}`}>
      <DuelCardBack />
      <span className={`duel-card-face ${suit.red ? 'duel-card-face--red' : ''}`} aria-hidden="true">
        <span className="duel-card-corner">{rankLabel}<span>{suit.symbol}</span></span>
        <span className="duel-card-corner duel-card-corner--bottom">{rankLabel}<span>{suit.symbol}</span></span>
        {isCourt ? (
          <span className="duel-card-court" style={{ '--court-position': `${(rank - 11) * 50}%` } as CSSProperties} />
        ) : (
          <span className="duel-card-rank">{rankLabel}</span>
        )}
      </span>
    </div>
  );
}
