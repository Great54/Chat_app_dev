export const SPIN_PRIZES = [10, 15, 25, 40, 60, 100, 150, 250] as const;

export interface DailySpinUsage {
  day: string;
  count: number;
}

export function localSpinDay(now = new Date()) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].join('-');
}

export function spinsRemaining(usage?: DailySpinUsage, day = localSpinDay()) {
  return usage?.day === day && usage.count > 0 ? 0 : 1;
}
