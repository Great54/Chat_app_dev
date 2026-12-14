import type { CSSProperties } from 'react';

const DICE_PER_ROUND = 4;
const TUMBLE_MS = 1450;
const PAUSE_BETWEEN_DICE_MS = 100;
const DIE_INTERVAL_MS = TUMBLE_MS + PAUSE_BETWEEN_DICE_MS;
export const DICE_ROLL_MS = DIE_INTERVAL_MS * (DICE_PER_ROUND - 1) + TUMBLE_MS;

const faces = [
  { value: 1, face: 'translateZ(var(--die-depth))', pitch: 0, yaw: 0, pips: [5] },
  { value: 2, face: 'rotateX(90deg) translateZ(var(--die-depth))', pitch: -90, yaw: 0, pips: [1, 9] },
  { value: 3, face: 'rotateY(90deg) translateZ(var(--die-depth))', pitch: 0, yaw: -90, pips: [1, 5, 9] },
  { value: 4, face: 'rotateY(-90deg) translateZ(var(--die-depth))', pitch: 0, yaw: 90, pips: [1, 3, 7, 9] },
  { value: 5, face: 'rotateX(-90deg) translateZ(var(--die-depth))', pitch: 90, yaw: 0, pips: [1, 3, 5, 7, 9] },
  { value: 6, face: 'rotateY(180deg) translateZ(var(--die-depth))', pitch: 0, yaw: 180, pips: [1, 3, 4, 6, 7, 9] },
];

function Die({ value, index, rolling }: { value: number; index: number; rolling: boolean }) {
  const landing = faces[value - 1];
  const direction = index % 2 === 0 ? 1 : -1;
  const motion = {
    '--die-pitch': `${landing.pitch}deg`,
    '--die-yaw': `${landing.yaw}deg`,
    '--die-tumble-pitch': `${landing.pitch + 720 * direction}deg`,
    '--die-tumble-yaw': `${landing.yaw + 360 * direction}deg`,
    '--die-start-yaw': `${direction * (35 + index * 22)}deg`,
    '--die-nudge': `${direction * (19 + index * 3)}px`,
    '--die-duration': `${TUMBLE_MS}ms`,
    '--die-delay': `${index * DIE_INTERVAL_MS}ms`,
  } as CSSProperties;

  return (
    <div className={`dice-perspective ${rolling ? 'dice-is-rolling' : ''}`} style={motion} aria-hidden="true">
      <span className="dice-ground-shadow" />
      <div className="dice-hop">
        <div className="dice-cube">
          {faces.map((face) => (
            <span key={face.value} className="dice-face" style={{ transform: face.face }}>
              {face.pips.map((pip) => (
                <i key={pip} className="dice-pip" style={{ gridColumn: (pip - 1) % 3 + 1, gridRow: Math.ceil(pip / 3) }} />
              ))}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function DiceSpotlight({ first, second, opponent, rolling }: {
  first: number[];
  second: number[];
  opponent: string;
  rolling: boolean;
}) {
  return (
    <div className="dice-spotlight w-full rounded-2xl border border-violet-300/25 px-2 pb-4 pt-3">
      <p className="relative text-[10px] font-black uppercase tracking-[.19em] text-violet-100">Live Arena</p>
      <div className="relative mt-3 grid grid-cols-2 gap-2 divide-x divide-white/15">
        {[{ name: 'You', dice: first }, { name: opponent, dice: second }].map(({ name, dice }, team) => (
          <div key={team} className="grid min-w-0 justify-items-center gap-2 px-1">
            <p className="max-w-full truncate text-xs font-bold text-violet-100">{name}</p>
            <div className="flex min-h-[94px] items-end justify-center gap-2 pb-4 sm:gap-4">
              {dice.map((value, index) => <Die key={index} value={value} index={team * 2 + index} rolling={rolling} />)}
            </div>
            <div className="min-h-6" aria-live="polite">
              {!rolling && <p className="text-sm font-black text-white sm:text-base">{dice.join(' + ')} = {dice.reduce((sum, value) => sum + value, 0)}</p>}
            </div>
          </div>
        ))}
      </div>
      {rolling && <p role="status" className="relative text-xs font-bold text-violet-100">Rolling one die at a time…</p>}
    </div>
  );
}
