import { useState } from 'react';
import { cn } from '@/lib/utils';
import { MascotAvatar } from './MascotAvatar';

export function PlayerAvatar({ name, picture, avatarId, guest = false, className }: {
  name: string; picture?: string | null; avatarId?: string | null; guest?: boolean; className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const size = cn('size-9 shrink-0', className);
  if (picture && picture !== failed && /^https:\/\/lh\d+\.googleusercontent\.com\/[^\s]+$/.test(picture)) {
    return <img src={picture} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
      className={cn('rounded-full bg-panel-2 object-cover', size)} onError={() => setFailed(picture)} />;
  }
  if (!guest) return <MascotAvatar avatarId={avatarId} alt="" className={size} />;
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  return <span aria-hidden className={cn('grid place-items-center rounded-xl bg-primary/10 text-sm font-black text-primary', size)}>{initials}</span>;
}
