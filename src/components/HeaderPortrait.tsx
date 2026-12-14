const positions = {
  chat: '0% 0%',
  board: '50% 0%',
  messages: '100% 0%',
  notifications: '0% 100%',
  room: '50% 100%',
  profile: '100% 100%',
} as const;

export default function HeaderPortrait({ icon, className = '' }: {
  icon: keyof typeof positions;
  className?: string;
}) {
  return <span aria-hidden="true" className={`header-portrait ${className}`}
    style={{ backgroundPosition: positions[icon] }} />;
}
