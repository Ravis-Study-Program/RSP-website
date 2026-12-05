import { IconBell } from '@tabler/icons-react';
import { Link, useLocation } from 'react-router-dom';

import { canViewAnnouncements } from '@/announcements';
import { useAnnouncementSummary } from '@/api/announcements';
import { useCurrentUser } from '@/api/queries';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function AnnouncementsBell() {
  const user = useCurrentUser();
  const location = useLocation();
  const allowed = canViewAnnouncements(user.data);
  const summary = useAnnouncementSummary(allowed);

  if (!allowed) return null;

  const unreadCount = summary.data?.unreadCount ?? 0;
  const active =
    location.pathname === '/announcements' ||
    location.pathname.startsWith('/announcements/');
  const label =
    unreadCount > 0
      ? `Announcements (${unreadCount} requiring attention)`
      : 'Announcements';

  return (
    <Link
      to="/announcements"
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      title="Announcements"
      className={cn(
        buttonVariants({ variant: 'ghost', size: 'icon' }),
        'relative size-10 text-muted-foreground hover:text-foreground',
        active && 'bg-muted text-foreground',
      )}
    >
      <IconBell size={19} aria-hidden="true" />
      {unreadCount > 0 ? (
        <span
          aria-hidden="true"
          data-testid="announcements-unread-badge"
          className="pointer-events-none absolute top-0.5 right-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-sm bg-destructive-soft px-1 text-xs leading-none font-semibold text-destructive ring-1 ring-destructive/40 tabular-nums"
        >
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      ) : null}
    </Link>
  );
}
