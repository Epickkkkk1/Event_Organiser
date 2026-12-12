'use client';

import { useState } from 'react';
import { cx } from '@/components/ui';
import { resolveActivityAvatarUrl } from '@/lib/discordActivity';

interface UserAvatarProps {
  avatarUrl?: string | null;
  name?: string | null;
  color?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'h-5 w-5 text-[10px]',
  sm: 'h-7 w-7 text-xs',
  md: 'h-9 w-9 text-sm',
  lg: 'h-12 w-12 text-base',
};

export function UserAvatar({
  avatarUrl,
  name,
  color,
  size = 'sm',
  className,
}: UserAvatarProps) {
  const [imgError, setImgError] = useState(false);
  const label = (name || '?').trim();
  const initial = label ? label.slice(0, 1).toUpperCase() : '?';
  const resolvedAvatarUrl = resolveActivityAvatarUrl(avatarUrl);

  if (resolvedAvatarUrl && !imgError) {
    return (
      <img
        src={resolvedAvatarUrl}
        alt={label}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={cx(
          'shrink-0 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/15',
          SIZE_CLASSES[size],
          className
        )}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white ring-1 ring-black/10 dark:ring-white/15',
        !color && 'bg-brand-700 dark:bg-teal-600',
        SIZE_CLASSES[size],
        className
      )}
      style={color ? { backgroundColor: color } : undefined}
    >
      {initial}
    </span>
  );
}
