import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { apiRequest } from '@/api/client';
import type { Enrollment } from '@/api/generated/models';
import { PersonRowActions } from '@/components/PersonRowActions';
import type { CurrentUser, Person, Season } from '@/types';

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>();
  return { ...actual, apiRequest: vi.fn() };
});

vi.mock('@/api/queries', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/queries')>();
  return { ...actual, demoMode: false };
});

const season: Season = {
  id: 'season-1',
  slug: 'season-one',
  name: 'Season One',
  status: 'open',
  startsAt: '2026-01-01T00:00:00Z',
  endsAt: '2026-12-31T00:00:00Z',
  location: '',
  imageUrl: '',
  resourcesUrl: '',
  memberCount: null,
  weekCount: null,
  summary: '',
};

const coordinator: CurrentUser = {
  id: 'coordinator',
  name: 'Coordinator',
  slug: 'coordinator',
  avatarUrl: null,
  email: 'coordinator@example.test',
  timezone: 'Australia/Adelaide',
  timezoneConfigured: true,
  emailVerified: true,
  mfaVerified: true,
  accountState: 'active',
  globalRoles: [],
  seasonRoles: [
    {
      seasonId: season.id,
      seasonSlug: season.slug,
      role: 'coordinator',
      state: 'active',
    },
  ],
  alumni: false,
  attemptCount: 0,
  mockInterviewCount: 0,
};

const mentor: CurrentUser = {
  ...coordinator,
  id: 'mentor',
  name: 'Mentor',
  slug: 'mentor',
  seasonRoles: [
    {
      seasonId: season.id,
      seasonSlug: season.slug,
      role: 'mentor',
      state: 'active',
    },
  ],
};

const student: Person = {
  id: 'student',
  name: 'Student Member',
  slug: 'student-member',
  initials: 'SM',
  avatarUrl: null,
  roles: ['student'],
  season: season.name,
  status: 'active',
  attempts: 0,
  interviews: 0,
  lastActiveAt: null,
  enrollmentId: 'enrollment-student',
  seasonRole: 'student',
  studentLevel: 'beginner',
  enrollmentState: 'active',
  mentorshipMentorId: 'mentor',
};

const enrollment: Enrollment = {
  id: 'enrollment-student',
  seasonId: season.id,
  userId: student.id,
  role: 'student',
  studentLevel: 'beginner',
  state: 'active',
  assignmentState: 'active',
};

function renderRowActions(props: Parameters<typeof PersonRowActions>[0]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PersonRowActions {...props} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(apiRequest).mockReset();
});

it('offers a coordinator Remove From Season beside Manage Account', async () => {
  const user = userEvent.setup();
  renderRowActions({
    viewer: coordinator,
    person: student,
    season,
    seasons: [season],
    enrollment,
    onChanged: vi.fn(),
  });
  await user.click(
    screen.getByRole('button', { name: 'More actions for Student Member' }),
  );
  expect(
    (await screen.findAllByRole('menuitem')).map((item) =>
      item.textContent?.trim(),
    ),
  ).toEqual(['Edit Details', 'Manage Account', 'Remove From Season']);
});

it('lets a coordinator reinstate a kicked student with a recorded reason', async () => {
  const user = userEvent.setup();
  const onChanged = vi.fn();
  const kickedStudent: Person = {
    ...student,
    status: 'kicked',
    enrollmentState: 'kicked',
    mentorshipMentorId: undefined,
    previousMentorIds: ['mentor'],
  };
  const kickedEnrollment: Enrollment = {
    ...enrollment,
    state: 'kicked',
    assignmentState: 'revoked',
    removalReason: 'Missed three weeks',
  };
  vi.mocked(apiRequest).mockResolvedValueOnce({
    ...enrollment,
    state: 'active',
    assignmentState: 'active',
    removalReason: null,
  });

  renderRowActions({
    viewer: coordinator,
    person: kickedStudent,
    season,
    seasons: [season],
    enrollment: kickedEnrollment,
    onChanged,
  });

  await user.click(
    screen.getByRole('button', { name: 'More actions for Student Member' }),
  );
  expect(
    (await screen.findAllByRole('menuitem')).map((item) =>
      item.textContent?.trim(),
    ),
  ).toEqual(['Manage Account', 'Reinstate to Season']);

  await user.click(
    screen.getByRole('menuitem', { name: 'Reinstate to Season' }),
  );
  expect(
    await screen.findByRole('dialog', { name: 'Reinstate Student Member?' }),
  ).toBeVisible();
  expect(screen.getByLabelText('Recorded Removal Reason')).toHaveValue(
    'Missed three weeks',
  );

  const submit = screen.getByRole('button', { name: 'Reinstate Member' });
  expect(submit).toBeDisabled();

  await user.type(
    screen.getByLabelText('Reinstatement Reason'),
    '  Returned after medical leave  ',
  );
  expect(submit).toBeDisabled();

  await user.type(
    screen.getByLabelText('Type Student Member to confirm'),
    'Student Member',
  );
  expect(submit).toBeEnabled();

  await user.click(submit);

  await waitFor(() =>
    expect(apiRequest).toHaveBeenCalledWith(
      '/seasons/season-1/members/enrollment-student/reinstate',
      {
        method: 'POST',
        body: JSON.stringify({ reason: 'Returned after medical leave' }),
      },
    ),
  );
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
});

it('shows an error when reinstatement fails', async () => {
  const user = userEvent.setup();
  const onChanged = vi.fn();
  vi.mocked(apiRequest).mockRejectedValueOnce(
    new Error('Recent MFA is required for this administrative action.'),
  );
  renderRowActions({
    viewer: coordinator,
    person: {
      ...student,
      status: 'kicked',
      enrollmentState: 'kicked',
      mentorshipMentorId: undefined,
    },
    season,
    seasons: [season],
    enrollment: {
      ...enrollment,
      state: 'kicked',
      assignmentState: 'revoked',
    },
    onChanged,
  });

  await user.click(
    screen.getByRole('button', { name: 'More actions for Student Member' }),
  );
  await user.click(
    await screen.findByRole('menuitem', { name: 'Reinstate to Season' }),
  );
  await user.type(
    await screen.findByLabelText('Reinstatement Reason'),
    'Mistaken removal',
  );
  await user.type(
    screen.getByLabelText('Type Student Member to confirm'),
    'Student Member',
  );
  await user.click(screen.getByRole('button', { name: 'Reinstate Member' }));

  expect(
    await screen.findByText(
      'Recent MFA is required for this administrative action.',
    ),
  ).toBeVisible();
  expect(onChanged).not.toHaveBeenCalled();
});

it('offers Reinstate to Season for withdrawn staff and hides it for mentors, completed members, and closed seasons', async () => {
  const user = userEvent.setup();
  const withdrawnMentor: Person = {
    ...student,
    id: 'mentor-2',
    name: 'Withdrawn Mentor',
    slug: 'withdrawn-mentor',
    roles: ['mentor'],
    seasonRole: 'mentor',
    studentLevel: 'not_applicable',
    status: 'withdrawn',
    enrollmentId: 'enrollment-mentor',
    enrollmentState: 'withdrawn',
    mentorshipMentorId: undefined,
  };
  const withdrawnEnrollment: Enrollment = {
    id: 'enrollment-mentor',
    seasonId: season.id,
    userId: 'mentor-2',
    role: 'mentor',
    studentLevel: 'not_applicable',
    state: 'withdrawn',
    assignmentState: 'revoked',
  };

  const { unmount } = renderRowActions({
    viewer: coordinator,
    person: withdrawnMentor,
    season,
    seasons: [season],
    enrollment: withdrawnEnrollment,
    onChanged: vi.fn(),
  });
  await user.click(
    screen.getByRole('button', { name: 'More actions for Withdrawn Mentor' }),
  );
  expect(
    (await screen.findAllByRole('menuitem')).map((item) =>
      item.textContent?.trim(),
    ),
  ).toEqual(['Manage Account', 'Reinstate to Season']);
  unmount();

  // Mentors cannot reinstate kicked students, even ones they previously mentored.
  const mentorView = renderRowActions({
    viewer: mentor,
    person: {
      ...student,
      status: 'kicked',
      enrollmentState: 'kicked',
      mentorshipMentorId: undefined,
      previousMentorIds: ['mentor'],
    },
    season,
    seasons: [season],
    onChanged: vi.fn(),
  });
  expect(
    screen.queryByRole('button', { name: 'More actions for Student Member' }),
  ).not.toBeInTheDocument();
  mentorView.unmount();

  // Closed seasons never allow reinstatement.
  const closedView = renderRowActions({
    viewer: coordinator,
    person: {
      ...student,
      status: 'kicked',
      enrollmentState: 'kicked',
      mentorshipMentorId: undefined,
    },
    season: { ...season, status: 'closed' },
    seasons: [{ ...season, status: 'closed' }],
    enrollment: { ...enrollment, state: 'kicked', assignmentState: 'revoked' },
    onChanged: vi.fn(),
  });
  expect(
    screen.queryByRole('button', { name: 'More actions for Student Member' }),
  ).not.toBeInTheDocument();
  closedView.unmount();

  // Completed enrollments cannot be reinstated.
  renderRowActions({
    viewer: coordinator,
    person: {
      ...student,
      status: 'completed',
      enrollmentState: 'completed',
      mentorshipMentorId: undefined,
    },
    season,
    seasons: [season],
    enrollment: {
      ...enrollment,
      state: 'completed',
      assignmentState: 'revoked',
    },
    onChanged: vi.fn(),
  });
  await user.click(
    screen.getByRole('button', { name: 'More actions for Student Member' }),
  );
  expect(
    (await screen.findAllByRole('menuitem')).map((item) =>
      item.textContent?.trim(),
    ),
  ).toEqual(['Manage Account']);
});
