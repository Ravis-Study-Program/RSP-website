import { useSelectedSeasonSlug } from '@/selectedSeason';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import {
  IconDots,
  IconLogout,
  IconMoon,
  IconSettings,
  IconSun,
} from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useNavigate, useLocation } from 'react-router-dom';

import { signOut } from '@/api/authClient';
import {
  useCurrentUser,
  useDiscordAvatarRefresh,
  useSeasons,
} from '@/api/queries';
import { useDisplayTimezone } from '@/auth/useDisplayTimezone';
import {
  navigationItems,
  navigationItemActive,
  type NavItem,
} from '@/navigation';
import { canViewAnnouncements } from '@/announcements';
import { AnnouncementsBell } from '@/components/AnnouncementsBell';
import { CanaryRoleSwitcher } from '@/components/CanaryBar';
import { CommandPalette } from '@/components/CommandPalette';
import { BetaBadge } from '@/components/BetaBadge';
import { Avatar, useCurrentPageTitle } from '@/components/Common';
import { cn } from '@/lib/utils';
import { initials } from '@/utils';

const brandClass =
  'flex min-h-12 items-center gap-3 rounded-lg px-1.5 text-sidebar-foreground no-underline outline-none focus-visible:ring-3 focus-visible:ring-ring/50';
const navLinkClass =
  'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-sidebar-muted no-underline outline-none hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-3 focus-visible:ring-ring/50';
const navLinkActiveClass = 'bg-sidebar-accent text-sidebar-foreground';
const mobileNavLinkClass =
  'flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 py-1.5 text-center text-[0.6875rem] leading-tight font-medium text-muted-foreground no-underline outline-none focus-visible:ring-3 focus-visible:ring-ring/50';
const mobileNavLinkActiveClass = 'bg-muted text-foreground';
const mobileNavLabelClass = 'block max-w-full truncate';
const mobileNavBarClass =
  'hidden max-[56rem]:grid fixed inset-x-0 bottom-0 z-30 grid-flow-col auto-cols-fr gap-1 border-t border-sidebar-border bg-sidebar px-1.5 pt-1.5 pb-[calc(0.4rem+env(safe-area-inset-bottom))]';
const sheetNavLinkClass =
  'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground no-underline outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50';
const sheetNavLinkActiveClass = 'bg-muted text-foreground';

function ThemeButton({
  theme,
  onToggle,
  inverse = false,
}: {
  theme: string;
  onToggle: () => void;
  inverse?: boolean;
}) {
  const Icon = theme === 'dark' ? IconSun : IconMoon;
  return (
    <Button
      variant="ghost"
      size={inverse ? 'default' : 'icon'}
      className={inverse ? cn(navLinkClass, 'w-full justify-start') : 'size-10'}
      type="button"
      onClick={onToggle}
      aria-label={`Use ${theme === 'dark' ? 'light' : 'dark'} theme`}
    >
      <Icon size={19} aria-hidden="true" />
      {inverse ? (
        <span>{theme === 'dark' ? 'Light Theme' : 'Dark Theme'}</span>
      ) : null}
    </Button>
  );
}

export function AppShell() {
  useDisplayTimezone();
  const userQuery = useCurrentUser();
  useDiscordAvatarRefresh(userQuery.data?.id);
  const seasons = useSeasons(Boolean(userQuery.data?.globalRoles.length));
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const pageTitle = useCurrentPageTitle();
  const [theme, setTheme] = useState(
    () =>
      localStorage.getItem('rsp-theme') ??
      (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
  );
  // The links follow the season last chosen in any table's season filter.
  const selectedSeason = useSelectedSeasonSlug();
  const navItems = useMemo(
    () => navigationItems(userQuery.data, seasons.data?.items),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userQuery.data, seasons.data?.items, selectedSeason],
  );
  const homePath = navItems[0]?.to ?? '/profile';
  const activeItem = navItems.find((item) =>
    navigationItemActive(item, location.pathname),
  );
  const handleSignOut = async () => {
    try {
      await signOut();
    } finally {
      queryClient.clear();
      navigate('/sign-in', { replace: true });
    }
  };

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('rsp-theme', theme);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#171717' : '#ffffff');
  }, [theme]);

  return (
    <div className="min-h-svh">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-3.5 focus:py-2.5 focus:text-sm focus:font-medium focus:text-primary-foreground focus:outline-none focus:ring-3 focus:ring-ring/50"
      >
        Skip to main content
      </a>
      <aside className="fixed inset-y-0 left-0 z-20 flex w-sidebar flex-col border-r border-sidebar-border bg-sidebar p-3 text-sidebar-foreground max-[56rem]:hidden">
        <Link className={brandClass} to={homePath} aria-label="RSP home">
          <img
            src="/assets/rsp-logo.png"
            alt=""
            className="size-10 rounded-sm object-contain"
          />
          <span className="grid leading-tight">
            <strong className="text-base font-semibold tracking-tight">
              Ravi’s Study Program
            </strong>
          </span>
        </Link>
        <NavLinks items={navItems} />
        <div className="mt-auto grid gap-3 pt-4">
          <Link className={navLinkClass} to="/settings">
            <IconSettings size={19} aria-hidden="true" /> Settings
          </Link>
          <ThemeButton
            theme={theme}
            onToggle={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            inverse
          />
          <div className="border-t border-sidebar-border pt-3">
            <Link
              to="/profile"
              aria-label={`Your profile, ${userQuery.data?.name ?? 'account'}`}
              className="flex items-center gap-3 rounded-lg px-1.5 py-2 text-sidebar-foreground no-underline outline-none hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <Avatar
                initials={initials(userQuery.data?.name ?? 'RSP')}
                avatarUrl={userQuery.data?.avatarUrl}
              />
              <span className="grid min-w-0 leading-snug">
                <strong className="truncate text-sm font-semibold">
                  {userQuery.data?.name ?? 'Loading account…'}
                </strong>
                <span className="truncate text-xs text-sidebar-muted">
                  @{userQuery.data?.slug}
                </span>
              </span>
            </Link>
          </div>
          {import.meta.env.VITE_SHOW_SIDEBAR_SIGN_OUT === 'true' ? (
            <Button
              variant="ghost"
              className={cn(navLinkClass, 'w-full justify-start')}
              type="button"
              onClick={() => void handleSignOut()}
            >
              <IconLogout size={19} aria-hidden="true" /> Sign Out
            </Button>
          ) : null}
        </div>
      </aside>
      <header className="sticky top-0 z-30 hidden min-h-16 items-center justify-between gap-3 border-b border-sidebar-border bg-sidebar px-3.5 py-2 text-sidebar-foreground max-[56rem]:flex">
        <Link
          className={cn(brandClass, 'shrink-0')}
          to={homePath}
          aria-label="RSP home"
        >
          <img
            src="/assets/rsp-logo.png"
            alt=""
            className="size-9 rounded-sm object-contain"
          />
          <strong className="text-base font-semibold tracking-tight max-[400px]:sr-only">
            RSP
          </strong>
        </Link>
        <div className="flex shrink-0 items-center gap-1">
          <Link
            to="/settings"
            aria-label="Account settings"
            className={buttonVariants({
              variant: 'ghost',
              size: 'icon',
              className: 'size-10',
            })}
          >
            <IconSettings size={19} aria-hidden="true" />
          </Link>
          <ThemeButton
            theme={theme}
            onToggle={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          />
        </div>
      </header>
      <div className="min-w-0 min-[56rem]:ml-sidebar">
        <header className="flex h-14 items-center justify-between gap-2 border-b border-border px-4 min-[56rem]:h-16 min-[56rem]:gap-4 min-[56rem]:px-8">
          <div className="flex min-w-0 items-center gap-3 text-sm">
            <span className="min-w-0 truncate font-medium">
              {pageTitle ||
                navItems.find((item) => location.pathname === item.to)?.label}
            </span>
            {activeItem?.beta && <BetaBadge />}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <CanaryRoleSwitcher />
            <CommandPalette
              items={navItems}
              showAnnouncements={canViewAnnouncements(userQuery.data)}
            />
            <AnnouncementsBell />
          </div>
        </header>
        <main
          id="main-content"
          className="min-h-[calc(100svh-4rem)] px-3.5 pt-5 pb-26 min-[56rem]:px-8 min-[56rem]:pt-8 min-[56rem]:pb-16 xl:px-12"
          tabIndex={-1}
        >
          <Outlet />
        </main>
      </div>
      <NavLinks items={navItems} mobile />
    </div>
  );
}

const MOBILE_NAV_LIMIT = 5;
const MOBILE_NAV_VISIBLE = 4;

const mobileNavShortLabels: Record<string, string> = {
  Administration: 'Admin',
  'Mock Interviews': 'Mocks',
  'Monday Updates': 'Updates',
  'Season Operations': 'Operations',
  'All Students': 'Students',
  'Mentor Teams': 'Teams',
  'My Students': 'Students',
};

function NavLinks({
  items,
  mobile = false,
}: {
  items: NavItem[];
  mobile?: boolean;
}) {
  const { pathname } = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const collapse = mobile && items.length > MOBILE_NAV_LIMIT;
  const visibleItems = collapse ? items.slice(0, MOBILE_NAV_VISIBLE) : items;
  const overflowItems = collapse ? items.slice(MOBILE_NAV_VISIBLE) : [];
  const moreActive = overflowItems.some((item) =>
    navigationItemActive(item, pathname),
  );

  const renderLink = (
    item: NavItem,
    baseClass: string,
    activeClass: string,
    labelClass?: string,
    onNavigate?: () => void,
  ) => {
    const Icon = item.icon;
    const mobileBar = labelClass !== undefined;
    const isActive = navigationItemActive(item, pathname);
    return (
      <Link
        key={item.to}
        to={item.to}
        aria-current={isActive ? 'page' : undefined}
        onClick={onNavigate}
        aria-label={
          mobileBar ? `${item.label}${item.beta ? ' (Beta)' : ''}` : undefined
        }
        title={mobileBar ? item.label : undefined}
        className={cn(baseClass, isActive && activeClass)}
      >
        <Icon size={19} aria-hidden={true} />
        <span
          className={cn(
            labelClass,
            item.beta && 'inline-flex items-center gap-1.5',
          )}
        >
          {mobileBar
            ? (mobileNavShortLabels[item.label] ?? item.label)
            : item.label}
          {item.beta && <BetaBadge compact={mobileBar} />}
        </span>
      </Link>
    );
  };

  if (!mobile) {
    return (
      <nav
        className="mt-5 grid min-h-0 content-start gap-1 overflow-y-auto"
        aria-label="Primary navigation"
      >
        {items.map((item) =>
          renderLink(item, navLinkClass, navLinkActiveClass),
        )}
      </nav>
    );
  }

  return (
    <nav className={mobileNavBarClass} aria-label="Mobile navigation">
      {visibleItems.map((item) =>
        renderLink(
          item,
          mobileNavLinkClass,
          mobileNavLinkActiveClass,
          mobileNavLabelClass,
        ),
      )}
      {collapse ? (
        <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
          <SheetTrigger
            render={
              <button
                type="button"
                className={cn(
                  mobileNavLinkClass,
                  moreActive && mobileNavLinkActiveClass,
                )}
              />
            }
          >
            <IconDots size={19} aria-hidden={true} />
            <span className={mobileNavLabelClass}>More</span>
          </SheetTrigger>
          <SheetContent
            side="bottom"
            className="max-h-[80svh] overflow-y-auto pb-[calc(1rem+env(safe-area-inset-bottom))]"
          >
            <SheetHeader>
              <SheetTitle>More</SheetTitle>
            </SheetHeader>
            <nav aria-label="More pages" className="grid gap-1">
              {overflowItems.map((item) =>
                renderLink(
                  item,
                  sheetNavLinkClass,
                  sheetNavLinkActiveClass,
                  undefined,
                  () => setMoreOpen(false),
                ),
              )}
            </nav>
          </SheetContent>
        </Sheet>
      ) : null}
    </nav>
  );
}
