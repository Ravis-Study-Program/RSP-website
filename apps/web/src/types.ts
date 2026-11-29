import type { LeetcodeProblem } from '@/api/generated/models';

export type GlobalRole = 'director' | 'system_admin';
export type SeasonRole = 'student' | 'mentor' | 'coordinator';
export type Role = GlobalRole | SeasonRole | 'graduate' | 'former_member';
export type SeasonStatus = 'open' | 'closed';
export type Difficulty = 'Easy' | 'Medium' | 'Hard';
export type AttemptOutcome = 'solved' | 'unsolved';

export interface CurrentUser {
  id: string;
  name: string;
  slug: string;
  avatarUrl: string | null;
  email: string;
  timezone: string;
  timezoneConfigured: boolean;
  emailVerified: boolean;
  mfaVerified: boolean;
  accountState: 'active' | 'suspended' | 'deletion_pending' | 'deleted';
  globalRoles: GlobalRole[];
  seasonRoles: Array<{
    seasonId: string;
    seasonSlug: string;
    role: SeasonRole;
    state: 'active' | 'completed' | 'kicked' | 'withdrawn';
  }>;
  alumni: boolean;
  practiceEnabled?: boolean;
  attemptCount: number;
  mockInterviewCount: number;
}

export interface Season {
  id: string;
  slug: string;
  name: string;
  status: SeasonStatus;
  startsAt: string;
  endsAt: string;
  location: string;
  imageUrl: string;
  resourcesUrl: string;
  memberCount: number | null;
  weekCount: number | null;
  summary: string;
}

export interface Attempt {
  seasonId?: string | null;
  id: string;
  problemId: string;
  /** Catalogue entry embedded by the API; absent once a problem leaves the catalogue. */
  catalogProblem?: LeetcodeProblem;
  problem: string;
  problemUrl?: string;
  difficulty: Difficulty | null;
  category: string | null;
  categories?: string[];
  weekId?: string | null;
  outcome: AttemptOutcome;
  minutes: number | null;
  /** Set by the attempt's owner once they have reviewed it. */
  reviewed: boolean;
  attemptedAt: string;
  notes: string;
}

export interface Person {
  id: string;
  name: string;
  slug: string;
  initials: string;
  avatarUrl: string | null;
  roles: Role[];
  season: string | null;
  status:
    | 'active'
    | 'completed'
    | 'unassigned'
    | 'kicked'
    | 'withdrawn'
    | 'suspended'
    | 'deletion_pending'
    | 'deleted'
    | null;
  attempts: number | null;
  interviews: number | null;
  mocksReceived?: number;
  mocksConducted?: number;
  email?: string;
  lastActiveAt: string | null;
  enrollmentId?: string;
  seasonRole?: SeasonRole;
  studentLevel?:
    'novice' | 'beginner' | 'intermediate' | 'advanced' | 'not_applicable';
  enrollmentState?: 'active' | 'completed' | 'kicked' | 'withdrawn';
  mentorshipMentorId?: string;
  previousMentorIds?: string[];
}

export interface MockRound {
  id: string;
  type: 'technical' | 'behavioural';
  apiType: 'behavioural' | 'leetcode' | 'custom';
  problemId?: string;
  catalogProblem?: LeetcodeProblem;
  link?: string;
  /** What a custom round covered; shown as its title. */
  description?: string;
  title: string;
  score: number | null;
  scores: Record<string, number>;
  notes: string;
  reviewed: boolean;
  intervieweeComment: string;
}

export interface MockInterview {
  seasonId?: string | null;
  weekId?: string | null;
  id: string;
  interviewee: Person;
  interviewer: Person;
  season: string | null;
  occurredAt: string;
  durationMinutes: number;
  notes: string;
  /** The interviewee's notes on the interview as a whole. */
  intervieweeNotes: string;
  rounds: MockRound[];
  reviewStatus: 'pending' | 'reviewed';
  reviewComments?: string;
}

export interface PageInfo {
  nextCursor: string | null;
  previousCursor: string | null;
  hasMore: boolean;
}

export interface Page<T> {
  items: T[];
  pageInfo: PageInfo;
  totalCount: number;
}
