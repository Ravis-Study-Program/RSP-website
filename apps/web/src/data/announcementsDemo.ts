import type {
  Announcement,
  AnnouncementAckConfig,
  AnnouncementAckMode,
  AnnouncementAckResult,
  AnnouncementAckSubmission,
  AnnouncementList,
  AnnouncementMutation,
  AnnouncementRecipient,
  AnnouncementRecipientList,
  AnnouncementSummary,
  AnnouncementTarget,
  AnnouncementTargetInput,
} from '@/api/generated/models';
import { ANNOUNCEMENT_REACTIONS } from '@/announcements';
import { people, seasons } from '@/data/demo';
import { selectedDemoUser } from '@/api/queries';
import type { CurrentUser } from '@/types';

interface DemoRecipientRecord {
  userId: string;
  name: string;
  slug: string;
  avatarUrl: string | null;
  readAt: string | null;
  acknowledgedAt: string | null;
  failedAttempts: number;
}

interface DemoAnnouncementRecord {
  id: string;
  title: string;
  bodyHtml: string;
  author: {
    id: string;
    name: string;
    slug: string;
    avatarUrl: string | null;
  };
  pinned: boolean;
  ackMode: AnnouncementAckMode;
  ackConfig: AnnouncementAckConfig;
  ackVersion: number;
  targets: AnnouncementTargetInput[];
  createdAt: string;
  updatedAt: string;
  editedAt: string | null;
  recipients: Map<string, DemoRecipientRecord>;
}

const VALID_REACTION_VALUES = new Set<string>(
  ANNOUNCEMENT_REACTIONS.map((item) => item.value),
);

function buildInitialRecords(): DemoAnnouncementRecord[] {
  const s2 = seasons[0];
  const initial: DemoAnnouncementRecord[] = [
    {
      id: '00000000-0000-7000-8000-00000000a001',
      title: 'Summer 2025/26 Kickoff & Weekly Expectations',
      bodyHtml:
        '<p>Welcome to Summer 2025/26! Please review the core weekly commitments carefully before Sunday:</p>' +
        '<ul>' +
        '<li><strong>Sunday Seminars</strong> run every Sunday at <strong>2:00 PM Adelaide time</strong>.</li>' +
        '<li><strong>Monday Updates</strong> are due by <strong>Monday 11:59 PM Adelaide time</strong> for the week that just finished.</li>' +
        '<li>Students are expected to log around <strong>30 hours per week</strong> across LeetCode practice and mock interviews.</li>' +
        '</ul>' +
        '<p>Complete the short comprehension check below to confirm you have read the schedule.</p>',
      author: {
        id: 'usr_01j_rsp_director',
        name: 'Avery Example',
        slug: 'avery-example',
        avatarUrl: null,
      },
      pinned: true,
      ackMode: 'quiz',
      ackConfig: {
        questions: [
          {
            prompt: 'When do Sunday Seminars run each week?',
            options: [
              'Saturday at 10:00 AM',
              'Sunday at 2:00 PM Adelaide time',
              'Monday at 6:00 PM',
              'Wednesday at 5:00 PM',
            ],
            correctIndex: 1,
          },
          {
            prompt: 'When is your weekly Monday Update due?',
            options: [
              'Sunday at 5:00 PM',
              'Monday at 11:59 PM Adelaide time',
              'Tuesday at 12:00 PM',
              'Friday at 11:59 PM',
            ],
            correctIndex: 1,
          },
          {
            prompt:
              'What is the expected weekly study commitment for students?',
            options: [
              '10 hours per week',
              '15 hours per week',
              '30 hours per week',
              '50 hours per week',
            ],
            correctIndex: 2,
          },
        ],
      },
      ackVersion: 1,
      targets: [{ kind: 'season_students', seasonId: s2.id }],
      createdAt: '2026-11-28T04:00:00Z',
      updatedAt: '2026-11-28T04:00:00Z',
      editedAt: null,
      recipients: new Map([
        [
          'usr_01j_rsp_student',
          {
            userId: 'usr_01j_rsp_student',
            name: 'Jordan Student',
            slug: 'jordan-student',
            avatarUrl: null,
            readAt: '2026-11-28T06:15:00Z',
            acknowledgedAt: '2026-11-28T06:17:00Z',
            failedAttempts: 1,
          },
        ],
        [
          'usr_01j_rsp_student_2',
          {
            userId: 'usr_01j_rsp_student_2',
            name: 'Riley Chen',
            slug: 'riley-chen',
            avatarUrl: null,
            readAt: '2026-11-28T08:00:00Z',
            acknowledgedAt: null,
            failedAttempts: 2,
          },
        ],
        [
          'usr_01j_rsp_student_3',
          {
            userId: 'usr_01j_rsp_student_3',
            name: 'Samira Patel',
            slug: 'samira-patel',
            avatarUrl: null,
            readAt: null,
            acknowledgedAt: null,
            failedAttempts: 0,
          },
        ],
      ]),
    },
    {
      id: '00000000-0000-7000-8000-00000000a002',
      title: 'Mentor Marking Cadence for Week 1',
      bodyHtml:
        '<p>Hi mentors, please finish marking your assigned students’ Monday updates by <strong>Wednesday evening</strong> so coordinators can review the cohort summary on Thursday morning.</p>' +
        '<p>If a student misses a week and requests an unlock, use the unlock controls on the Monday Updates page rather than marking them manually in Discord.</p>' +
        '<p>To confirm you have read this note, type the keyword <code>mergesort</code> below.</p>',
      author: {
        id: 'usr_01j_rsp_director',
        name: 'Avery Example',
        slug: 'avery-example',
        avatarUrl: null,
      },
      pinned: false,
      ackMode: 'keyword',
      ackConfig: { keyword: 'mergesort' },
      ackVersion: 1,
      targets: [{ kind: 'current_mentors' }],
      createdAt: '2026-11-27T09:30:00Z',
      updatedAt: '2026-11-27T09:30:00Z',
      editedAt: null,
      recipients: new Map([
        [
          'usr_01j_rsp_mentor',
          {
            userId: 'usr_01j_rsp_mentor',
            name: 'Morgan Mentor',
            slug: 'morgan-mentor',
            avatarUrl: null,
            readAt: '2026-11-27T11:00:00Z',
            acknowledgedAt: '2026-11-27T11:02:00Z',
            failedAttempts: 0,
          },
        ],
      ]),
    },
    {
      id: '00000000-0000-7000-8000-00000000a003',
      title: 'Graduate Referral Opt-In Now Open',
      bodyHtml:
        '<p>Graduates working at tech companies can now opt in on the Jobs page to review referral requests from current RSP students and alumni.</p>' +
        '<p>Pick the <strong>Rocket</strong> icon below to confirm you saw this update.</p>',
      author: {
        id: 'usr_01j_rsp_director',
        name: 'Avery Example',
        slug: 'avery-example',
        avatarUrl: null,
      },
      pinned: false,
      ackMode: 'reaction',
      ackConfig: { reaction: 'rocket' },
      ackVersion: 1,
      targets: [{ kind: 'graduates' }],
      createdAt: '2026-11-25T05:00:00Z',
      updatedAt: '2026-11-25T05:00:00Z',
      editedAt: null,
      recipients: new Map(),
    },
    {
      id: '00000000-0000-7000-8000-00000000a004',
      title: 'Scheduled LeetCode Catalogue Sync',
      bodyHtml:
        '<p>The automated LeetCode problem catalogue sync runs every Sunday at <strong>03:00 UTC</strong>. Newly added problems appear automatically after the run completes.</p>' +
        '<p>No downtime is expected, and your practice history is unaffected.</p>',
      author: {
        id: 'usr_01j_rsp_director',
        name: 'Avery Example',
        slug: 'avery-example',
        avatarUrl: null,
      },
      pinned: false,
      ackMode: 'button',
      ackConfig: {},
      ackVersion: 1,
      targets: [{ kind: 'all' }],
      createdAt: '2026-11-20T01:00:00Z',
      updatedAt: '2026-11-20T01:00:00Z',
      editedAt: null,
      recipients: new Map([
        [
          'usr_01j_rsp_student',
          {
            userId: 'usr_01j_rsp_student',
            name: 'Jordan Student',
            slug: 'jordan-student',
            avatarUrl: null,
            readAt: '2026-11-20T03:00:00Z',
            acknowledgedAt: '2026-11-20T03:01:00Z',
            failedAttempts: 0,
          },
        ],
      ]),
    },
    {
      id: '00000000-0000-7000-8000-00000000a005',
      title: 'Past Seminar Slides & Study Room Index Updated',
      bodyHtml:
        '<p>We have refreshed the shared index of past seminar decks, whiteboard walkthroughs, and Discord study room links for the current cohort.</p>' +
        '<p>This is an FYI-only update — no acknowledgement is required.</p>',
      author: {
        id: 'usr_01j_rsp_director',
        name: 'Avery Example',
        slug: 'avery-example',
        avatarUrl: null,
      },
      pinned: false,
      ackMode: 'none',
      ackConfig: {},
      ackVersion: 1,
      targets: [{ kind: 'all' }],
      createdAt: '2026-11-18T02:00:00Z',
      updatedAt: '2026-11-18T02:00:00Z',
      editedAt: null,
      recipients: new Map([
        [
          'usr_01j_rsp_student',
          {
            userId: 'usr_01j_rsp_student',
            name: 'Jordan Student',
            slug: 'jordan-student',
            avatarUrl: null,
            readAt: '2026-11-18T05:00:00Z',
            acknowledgedAt: null,
            failedAttempts: 0,
          },
        ],
        [
          'usr_01j_rsp_student_2',
          {
            userId: 'usr_01j_rsp_student_2',
            name: 'Riley Chen',
            slug: 'riley-chen',
            avatarUrl: null,
            readAt: null,
            acknowledgedAt: null,
            failedAttempts: 0,
          },
        ],
      ]),
    },
  ];
  return initial;
}

let demoRecords: DemoAnnouncementRecord[] = buildInitialRecords();

export function resetDemoAnnouncements() {
  demoRecords = buildInitialRecords();
}

function userMatchesTarget(
  user: CurrentUser,
  target: AnnouncementTargetInput,
): boolean {
  switch (target.kind) {
    case 'all':
      return (
        user.globalRoles.length > 0 ||
        user.alumni ||
        user.seasonRoles.some((entry) => entry.state === 'active')
      );
    case 'current_mentors':
      return user.seasonRoles.some(
        (entry) => entry.role === 'mentor' && entry.state === 'active',
      );
    case 'graduates':
      return user.alumni;
    case 'season_members':
      return user.seasonRoles.some(
        (entry) =>
          entry.seasonId === target.seasonId &&
          (entry.state === 'active' || entry.state === 'completed'),
      );
    case 'season_students':
      return user.seasonRoles.some(
        (entry) =>
          entry.seasonId === target.seasonId &&
          entry.role === 'student' &&
          (entry.state === 'active' || entry.state === 'completed'),
      );
    case 'season_mentors':
      return user.seasonRoles.some(
        (entry) =>
          entry.seasonId === target.seasonId &&
          entry.role === 'mentor' &&
          (entry.state === 'active' || entry.state === 'completed'),
      );
  }
}

function ensureViewerRecipient(
  record: DemoAnnouncementRecord,
  user: CurrentUser,
): DemoRecipientRecord | undefined {
  const targeted = record.targets.some((target) =>
    userMatchesTarget(user, target),
  );
  if (!targeted) return undefined;
  let existing = record.recipients.get(user.id);
  if (!existing) {
    existing = {
      userId: user.id,
      name: user.name,
      slug: user.slug,
      avatarUrl: user.avatarUrl ?? null,
      readAt: null,
      acknowledgedAt: null,
      failedAttempts: 0,
    };
    record.recipients.set(user.id, existing);
  }
  return existing;
}

function canManageRecord(
  user: CurrentUser,
  targets: AnnouncementTargetInput[],
): boolean {
  if (
    user.globalRoles.some(
      (role) => role === 'director' || role === 'system_admin',
    )
  )
    return true;
  if (!targets.length) return false;
  return targets.every((target) => {
    if (
      target.kind !== 'season_members' &&
      target.kind !== 'season_students' &&
      target.kind !== 'season_mentors'
    )
      return false;
    return user.seasonRoles.some(
      (entry) =>
        entry.seasonId === target.seasonId &&
        entry.role === 'coordinator' &&
        entry.state === 'active',
    );
  });
}

function canViewReport(
  user: CurrentUser,
  targets: AnnouncementTargetInput[],
): boolean {
  if (canManageRecord(user, targets)) return true;
  if (!targets.length) return false;
  return targets.every((target) => {
    if (
      target.kind !== 'season_members' &&
      target.kind !== 'season_students' &&
      target.kind !== 'season_mentors'
    )
      return false;
    return user.seasonRoles.some(
      (entry) =>
        entry.seasonId === target.seasonId &&
        entry.role === 'coordinator' &&
        (entry.state === 'active' || entry.state === 'completed'),
    );
  });
}

function hydrateTargets(
  targets: AnnouncementTargetInput[],
): AnnouncementTarget[] {
  return targets.map((target) => {
    const season = target.seasonId
      ? seasons.find((item) => item.id === target.seasonId)
      : undefined;
    return {
      kind: target.kind,
      seasonId: target.seasonId ?? null,
      seasonName: season?.name ?? null,
      seasonSlug: season?.slug ?? null,
      seasonStartsAt: season?.startsAt ?? null,
    };
  });
}

function toAnnouncement(
  record: DemoAnnouncementRecord,
  user: CurrentUser,
  emailsQueued?: number,
): Announcement {
  const viewerRecipient = ensureViewerRecipient(record, user);
  const targeted = Boolean(viewerRecipient);
  const readAt = viewerRecipient?.readAt ?? null;
  const acknowledgedAt = viewerRecipient?.acknowledgedAt ?? null;
  const needsAction = targeted
    ? record.ackMode === 'none'
      ? readAt === null
      : acknowledgedAt === null
    : false;
  const canManage = canManageRecord(user, record.targets);
  const canReport = canViewReport(user, record.targets);
  const recipients = [...record.recipients.values()];

  return {
    id: record.id,
    title: record.title,
    bodyHtml: record.bodyHtml,
    author: record.author,
    pinned: record.pinned,
    ackMode: record.ackMode,
    ackVersion: record.ackVersion,
    ackChallenge:
      record.ackMode === 'reaction'
        ? {
            reactionOptions: ANNOUNCEMENT_REACTIONS.map((item) => item.value),
          }
        : record.ackMode === 'quiz'
          ? {
              questions: (record.ackConfig.questions ?? []).map((q) => ({
                prompt: q.prompt,
                options: [...q.options],
              })),
            }
          : undefined,
    ackConfig: canManage ? structuredClone(record.ackConfig) : undefined,
    targets: hydrateTargets(record.targets),
    targeted,
    readAt,
    acknowledgedAt,
    needsAction,
    canManage,
    canViewReport: canReport,
    stats: canReport
      ? {
          recipientCount: recipients.length,
          readCount: recipients.filter((r) => r.readAt !== null).length,
          acknowledgedCount: recipients.filter((r) => r.acknowledgedAt !== null)
            .length,
        }
      : undefined,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    editedAt: record.editedAt,
    ...(emailsQueued !== undefined ? { emailsQueued } : {}),
  };
}

function sortedRecords() {
  return [...demoRecords].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
}

function seedDemoRecipients(
  targets: AnnouncementTargetInput[],
  user: CurrentUser,
): Map<string, DemoRecipientRecord> {
  const map = new Map<string, DemoRecipientRecord>();
  for (const person of people.slice(0, 4)) {
    map.set(person.id, {
      userId: person.id,
      name: person.name,
      slug: person.slug,
      avatarUrl: person.avatarUrl ?? null,
      readAt: null,
      acknowledgedAt: null,
      failedAttempts: 0,
    });
  }
  if (targets.some((target) => userMatchesTarget(user, target))) {
    map.set(user.id, {
      userId: user.id,
      name: user.name,
      slug: user.slug,
      avatarUrl: user.avatarUrl ?? null,
      readAt: null,
      acknowledgedAt: null,
      failedAttempts: 0,
    });
  }
  return map;
}

export function demoAnnouncementRequest(
  path: string,
  method = 'GET',
  body?: unknown,
): unknown {
  const user = selectedDemoUser();
  if (path === '/announcements' && method === 'GET') {
    const items = sortedRecords().map((record) => toAnnouncement(record, user));
    const unreadCount = items.filter((item) => item.needsAction).length;
    return { items, unreadCount } satisfies AnnouncementList;
  }
  if (path === '/announcements/summary' && method === 'GET') {
    const items = sortedRecords().map((record) => toAnnouncement(record, user));
    return {
      unreadCount: items.filter((item) => item.needsAction).length,
    } satisfies AnnouncementSummary;
  }
  if (path === '/announcements' && method === 'POST') {
    const input = body as AnnouncementMutation;
    if (!canManageRecord(user, input.targets)) {
      throw new Error('Coordinators can only target their own open season.');
    }
    const now = new Date().toISOString();
    const record: DemoAnnouncementRecord = {
      id: `00000000-0000-7000-8000-${String(Date.now()).slice(-12).padStart(12, '0')}`,
      title: input.title.trim(),
      bodyHtml: input.bodyHtml,
      author: {
        id: user.id,
        name: user.name,
        slug: user.slug,
        avatarUrl: user.avatarUrl ?? null,
      },
      pinned: input.pinned,
      ackMode: input.ackMode,
      ackConfig: structuredClone(input.ackConfig ?? {}),
      ackVersion: 1,
      targets: input.targets,
      createdAt: now,
      updatedAt: now,
      editedAt: null,
      recipients: seedDemoRecipients(input.targets, user),
    };
    demoRecords = [record, ...demoRecords];
    return toAnnouncement(
      record,
      user,
      input.sendEmail ? record.recipients.size : undefined,
    );
  }

  const readMatch = /^\/announcements\/([^/]+)\/read$/.exec(path);
  if (readMatch && method === 'POST') {
    const record = demoRecords.find((item) => item.id === readMatch[1]);
    if (!record) throw new Error('The requested resource does not exist.');
    const recipient = ensureViewerRecipient(record, user);
    if (recipient && !recipient.readAt) {
      recipient.readAt = new Date().toISOString();
    }
    return undefined;
  }

  const ackMatch = /^\/announcements\/([^/]+)\/acknowledge$/.exec(path);
  if (ackMatch && method === 'POST') {
    const record = demoRecords.find((item) => item.id === ackMatch[1]);
    if (!record) throw new Error('The requested resource does not exist.');
    const recipient = ensureViewerRecipient(record, user);
    if (!recipient) {
      throw new Error(
        'Only targeted recipients can acknowledge this announcement.',
      );
    }
    if (recipient.acknowledgedAt) {
      return {
        acknowledged: true,
        acknowledgedAt: recipient.acknowledgedAt,
      } satisfies AnnouncementAckResult;
    }
    const sub = (body ?? {}) as AnnouncementAckSubmission;
    if (record.ackMode === 'none') {
      throw new Error('This announcement does not require acknowledgement.');
    }
    if (record.ackMode === 'keyword') {
      const expected = (record.ackConfig.keyword ?? '').trim().toLowerCase();
      const got = (sub.keyword ?? '').trim().toLowerCase();
      if (!got) throw new Error('Enter the keyword from the announcement.');
      if (got !== expected) {
        recipient.readAt ??= new Date().toISOString();
        recipient.failedAttempts += 1;
        return {
          acknowledged: false,
          acknowledgedAt: null,
          message:
            'That keyword does not match. Check the announcement and try again.',
        } satisfies AnnouncementAckResult;
      }
    } else if (record.ackMode === 'reaction') {
      const got = (sub.reaction ?? '').trim().toLowerCase();
      if (!VALID_REACTION_VALUES.has(got)) {
        throw new Error('Choose a reaction icon.');
      }
      if (got !== record.ackConfig.reaction) {
        recipient.readAt ??= new Date().toISOString();
        recipient.failedAttempts += 1;
        return {
          acknowledged: false,
          acknowledgedAt: null,
          message:
            'Not that icon. Re-read the announcement to find the right reaction.',
        } satisfies AnnouncementAckResult;
      }
    } else if (record.ackMode === 'quiz') {
      const questions = record.ackConfig.questions ?? [];
      const answers = sub.answers ?? [];
      if (answers.length !== questions.length) {
        throw new Error('Answer every question before submitting.');
      }
      let correct = 0;
      questions.forEach((question, index) => {
        if (answers[index] === question.correctIndex) correct += 1;
      });
      if (correct !== questions.length) {
        recipient.readAt ??= new Date().toISOString();
        recipient.failedAttempts += 1;
        return {
          acknowledged: false,
          acknowledgedAt: null,
          correctCount: correct,
          totalCount: questions.length,
          message: `${correct} of ${questions.length} correct. Re-read the announcement and try again.`,
        } satisfies AnnouncementAckResult;
      }
      const now = new Date().toISOString();
      recipient.readAt ??= now;
      recipient.acknowledgedAt = now;
      return {
        acknowledged: true,
        acknowledgedAt: now,
        correctCount: correct,
        totalCount: questions.length,
      } satisfies AnnouncementAckResult;
    }

    const now = new Date().toISOString();
    recipient.readAt ??= now;
    recipient.acknowledgedAt = now;
    return {
      acknowledged: true,
      acknowledgedAt: now,
    } satisfies AnnouncementAckResult;
  }

  const recipientsMatch = /^\/announcements\/([^/]+)\/recipients$/.exec(path);
  if (recipientsMatch && method === 'GET') {
    const record = demoRecords.find((item) => item.id === recipientsMatch[1]);
    if (!record) throw new Error('The requested resource does not exist.');
    if (!canViewReport(user, record.targets)) {
      throw new Error(
        'You do not have permission to view recipient reports for this announcement.',
      );
    }
    ensureViewerRecipient(record, user);
    const items: AnnouncementRecipient[] = [...record.recipients.values()]
      .map((rec) => ({
        userId: rec.userId,
        name: rec.name,
        slug: rec.slug,
        avatarUrl: rec.avatarUrl,
        status: (rec.acknowledgedAt
          ? 'acknowledged'
          : rec.readAt
            ? 'read'
            : 'unread') as AnnouncementRecipient['status'],
        readAt: rec.readAt,
        acknowledgedAt: rec.acknowledgedAt,
        failedAttempts: rec.failedAttempts,
      }))
      .sort((a, b) => {
        const rank = (s: AnnouncementRecipient['status']) =>
          s === 'unread' ? 0 : s === 'read' ? 1 : 2;
        return rank(a.status) - rank(b.status) || a.name.localeCompare(b.name);
      });
    return { items } satisfies AnnouncementRecipientList;
  }

  const singleMatch = /^\/announcements\/([^/]+)$/.exec(path);
  if (singleMatch) {
    const idx = demoRecords.findIndex((item) => item.id === singleMatch[1]);
    if (idx === -1) throw new Error('The requested resource does not exist.');
    const record = demoRecords[idx];
    if (method === 'GET') return toAnnouncement(record, user);
    if (method === 'PATCH') {
      const input = body as AnnouncementMutation;
      if (
        !canManageRecord(user, record.targets) ||
        !canManageRecord(user, input.targets)
      ) {
        throw new Error(
          'You do not have permission to edit this announcement.',
        );
      }
      const now = new Date().toISOString();
      const resetAck =
        Boolean(input.requireReacknowledge) ||
        (input.ackMode !== 'none' && record.ackMode !== input.ackMode);
      record.title = input.title.trim();
      record.bodyHtml = input.bodyHtml;
      record.pinned = input.pinned;
      record.ackMode = input.ackMode;
      record.ackConfig = structuredClone(input.ackConfig ?? {});
      record.targets = input.targets;
      record.updatedAt = now;
      record.editedAt = now;
      if (resetAck) {
        record.ackVersion += 1;
        record.recipients.forEach((rec) => {
          rec.acknowledgedAt = null;
          rec.failedAttempts = 0;
        });
      }
      return toAnnouncement(
        record,
        user,
        input.sendEmail ? record.recipients.size : undefined,
      );
    }
    if (method === 'DELETE') {
      if (!canManageRecord(user, record.targets)) {
        throw new Error(
          'You do not have permission to delete this announcement.',
        );
      }
      demoRecords = demoRecords.filter((item) => item.id !== record.id);
      return undefined;
    }
  }

  throw new Error(`Unhandled demo announcement route: ${method} ${path}`);
}
