import {
  IconBolt,
  IconFlame,
  IconRocket,
  IconStar,
  IconTarget,
  IconTrophy,
} from '@tabler/icons-react';
import type { ComponentType } from 'react';

import { formatProgramDate } from '@/activityDates';
import type {
  AnnouncementAckConfigReaction,
  AnnouncementAckMode,
  AnnouncementTarget,
  AnnouncementTargetKind,
} from '@/api/generated/models';
import type { BadgeTone } from '@/badgeTones';
import type { CurrentUser, Season } from '@/types';

export interface ReactionOption {
  value: AnnouncementAckConfigReaction;
  label: string;
  icon: ComponentType<{
    size?: number;
    'aria-hidden'?: boolean | 'true' | 'false';
  }>;
}

export const ANNOUNCEMENT_REACTIONS: ReactionOption[] = [
  { value: 'star', label: 'Star', icon: IconStar },
  { value: 'flame', label: 'Flame', icon: IconFlame },
  { value: 'bolt', label: 'Bolt', icon: IconBolt },
  { value: 'target', label: 'Target', icon: IconTarget },
  { value: 'rocket', label: 'Rocket', icon: IconRocket },
  { value: 'trophy', label: 'Trophy', icon: IconTrophy },
];

export const ACK_MODE_LABELS: Record<AnnouncementAckMode, string> = {
  none: 'None (FYI Only)',
  button: 'Simple Acknowledge Button',
  keyword: 'Hidden Keyword',
  reaction: 'Reaction Icon',
  quiz: 'Multiple-Choice Quiz',
};

export function shortSeasonLabel(
  name?: string | null,
  startsAt?: string | null,
) {
  if (startsAt && !Number.isNaN(Date.parse(startsAt))) {
    const start = Number(formatProgramDate(startsAt).slice(-2));
    return `${String(start).padStart(2, '0')}/${String((start + 1) % 100).padStart(2, '0')}`;
  }
  return name ?? 'Season';
}

export function announcementTargetLabel(target: AnnouncementTarget): string {
  switch (target.kind) {
    case 'all':
      return 'All Members';
    case 'current_mentors':
      return 'Current Mentors';
    case 'graduates':
      return 'Graduates';
    case 'season_members':
      return `${shortSeasonLabel(target.seasonName, target.seasonStartsAt)} Members`;
    case 'season_students':
      return `${shortSeasonLabel(target.seasonName, target.seasonStartsAt)} Students`;
    case 'season_mentors':
      return `${shortSeasonLabel(target.seasonName, target.seasonStartsAt)} Mentors`;
  }
}

export function announcementTargetTitle(target: AnnouncementTarget): string {
  if (!target.seasonName) return announcementTargetLabel(target);
  const roleSuffix: Record<AnnouncementTargetKind, string> = {
    all: '',
    current_mentors: '',
    graduates: '',
    season_members: 'all members',
    season_students: 'students',
    season_mentors: 'mentors',
  };
  return `${target.seasonName} (${roleSuffix[target.kind]})`;
}

export function announcementTargetTone(target: AnnouncementTarget): BadgeTone {
  switch (target.kind) {
    case 'all':
      return 'info';
    case 'current_mentors':
    case 'season_mentors':
      return 'purple';
    case 'graduates':
      return 'success';
    case 'season_students':
      return 'orange';
    case 'season_members':
      return 'neutral';
  }
}

export function announcementPreviewText(
  bodyHtml: string,
  maxLength = 130,
): string {
  const plain = bodyHtml
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= maxLength) return plain;
  return `${plain.slice(0, maxLength - 1).trimEnd()}…`;
}

export function canViewAnnouncements(user?: CurrentUser): boolean {
  if (!user) return false;
  if (user.globalRoles.length > 0 || user.alumni) return true;
  return user.seasonRoles.some(
    (entry) => entry.state === 'active' || entry.state === 'completed',
  );
}

export function isGlobalAnnouncementAdmin(user?: CurrentUser): boolean {
  return Boolean(
    user?.globalRoles.some(
      (role) => role === 'director' || role === 'system_admin',
    ),
  );
}

export function activeCoordinatorSeasonIds(user?: CurrentUser): string[] {
  return (
    user?.seasonRoles
      .filter(
        (entry) => entry.role === 'coordinator' && entry.state === 'active',
      )
      .map((entry) => entry.seasonId) ?? []
  );
}

export function canCreateAnnouncements(user?: CurrentUser): boolean {
  if (!user) return false;
  return (
    isGlobalAnnouncementAdmin(user) ||
    activeCoordinatorSeasonIds(user).length > 0
  );
}

export function manageableAnnouncementSeasons(
  user?: CurrentUser,
  seasons: Season[] = [],
): Season[] {
  if (isGlobalAnnouncementAdmin(user)) return seasons;
  const allowed = new Set(activeCoordinatorSeasonIds(user));
  return seasons.filter(
    (season) => season.status === 'open' && allowed.has(season.id),
  );
}
