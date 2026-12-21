import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { apiRequest } from '@/api/client';
import {
  useActivitySummary,
  useMockInterviewPages,
  useCurrentUser,
  useSeasons,
  useUserAttempts,
  useUserParticipation,
  useUserPracticeSettings,
  useUserProfile,
} from '@/api/queries';
import { ProfilePage } from '@/pages/ProfilePage';
import type { CurrentUser, Person } from '@/types';

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>();
  return { ...actual, apiRequest: vi.fn() };
});

vi.mock('@/api/queries', () => ({
  currentUserOptions: { queryKey: ['current-user'] },
  demoMode: false,
  useCurrentUser: vi.fn(),
  useSeasons: vi.fn(),
  useSeasonPeople: vi.fn(() => ({ data: undefined })),
  useUserAttempts: vi.fn(),
  usePracticeGoals: vi.fn(() => ({ Easy: 10, Medium: 25, Hard: 40 })),
  useUserProfile: vi.fn(),
  useLeetcodeCategories: vi.fn(() => ({ data: [], isError: false })),
  useSeasonWeeks: vi.fn(() => ({ data: { items: [] }, isError: false })),
  useActivitySummary: vi.fn(() => ({
    data: {
      attemptCount: 0,
      mockInterviewCount: 0,
      mocksReceived: 0,
      mocksConducted: 0,
      lastActivityAt: null,
    },
    isError: false,
  })),
  useMockInterviewPages: vi.fn(() => ({
    data: undefined,
    isLoading: false,
    isError: false,
  })),
  useMockInterviewSummary: vi.fn(() => ({ data: undefined })),
  usePracticeSettings: vi.fn(() => ({
    data: {
      goalsEnabled: true,
      easyMinutes: 10,
      mediumMinutes: 25,
      hardMinutes: 40,
      weeklyHours: 30,
      weeklyEasy: 3,
      weeklyMedium: 5,
      weeklyHard: 2,
      weeklyMocks: 4,
    },
  })),
  useUserPracticeSettings: vi.fn(() => ({ data: undefined })),
  useUserParticipation: vi.fn(() => ({
    data: {
      items: [
        {
          id: 'enrollment-1',
          seasonId: 'season-1',
          seasonName: 'Season One',
          startAt: '2026-01-01',
          endAt: '2026-12-31',
          role: 'student',
          state: 'active',
          lastStudentLevel: 'novice',
          periods: [],
        },
      ],
    },
    isLoading: false,
    isError: false,
  })),
}));

const currentUser: CurrentUser = {
  id: 'user-1',
  name: 'Member One',
  slug: 'member-one',
  avatarUrl: null,
  email: 'member@example.test',
  timezone: 'Australia/Adelaide',
  timezoneConfigured: true,
  emailVerified: true,
  mfaVerified: false,
  accountState: 'active',
  globalRoles: [],
  seasonRoles: [
    {
      seasonId: 'season-1',
      seasonSlug: 'season-one',
      role: 'student',
      state: 'active',
    },
  ],
  alumni: false,
  attemptCount: 0,
  mockInterviewCount: 0,
};

/** Renders the signed-in member's own profile. */
function renderOwnProfile(me: CurrentUser) {
  vi.mocked(useCurrentUser).mockReturnValue({
    data: me,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useCurrentUser>);
  vi.mocked(useSeasons).mockReturnValue({
    data: {
      items: [
        {
          id: 'season-1',
          slug: 'season-one',
          name: 'Season One',
          startsAt: '2026-01-01T00:00:00Z',
          endsAt: '2026-12-31T00:00:00Z',
        },
      ],
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useSeasons>);
  vi.mocked(useUserProfile).mockReturnValue({
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useUserProfile>);
  vi.mocked(useUserAttempts).mockReturnValue({
    data: { items: [] },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useUserAttempts>);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/profile']}>
        <ProfilePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('username suggestion', () => {
  it('requests a uniqueness-aware suggestion from the API', async () => {
    vi.mocked(apiRequest).mockResolvedValueOnce({ slug: 'member-one-2' });
    const user = userEvent.setup();
    // Someone who has mentored can change their own username.
    renderOwnProfile({
      ...currentUser,
      seasonRoles: [
        ...currentUser.seasonRoles,
        {
          seasonId: 'season-2',
          seasonSlug: 'season-two',
          role: 'mentor',
          state: 'active',
        },
      ],
    });

    // Profiles are all time only, with no season picker.
    expect(
      screen.queryByRole('combobox', { name: 'View activity' }),
    ).not.toBeInTheDocument();
    expect(useActivitySummary).toHaveBeenLastCalledWith('user-1');
    expect(
      screen.getByRole('region', { name: 'Recent Activity' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'LeetCode per week' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Mock Interviews per week' }),
    ).toBeInTheDocument();
    expect(useUserAttempts).toHaveBeenLastCalledWith('user-1', true);
    expect(useMockInterviewPages).toHaveBeenLastCalledWith(
      expect.objectContaining({ mode: 'all', userId: 'user-1' }),
      false,
    );
    await user.click(screen.getByRole('button', { name: /edit profile/i }));
    await user.click(screen.getByRole('button', { name: 'Suggest' }));

    expect(apiRequest).toHaveBeenCalledWith('/me/slug-suggestion');
    expect(await screen.findByLabelText('Username')).toHaveValue(
      'member-one-2',
    );
  });

  it('tells students to ask their mentor to change their name or username', async () => {
    const user = userEvent.setup();
    renderOwnProfile(currentUser);
    await user.click(screen.getByRole('button', { name: /edit profile/i }));

    expect(screen.getByLabelText('Name')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Username')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Username')).toHaveValue('member-one');
    expect(
      screen.queryByRole('button', { name: 'Suggest' }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Username')).toHaveAccessibleDescription(
      'Ask your mentor if you want to change your name or username.',
    );
  });
});

describe('mentor profiles', () => {
  it('does not show the weekly charts', () => {
    const mentor: Person = {
      id: 'user-2',
      name: 'Mentor One',
      slug: 'dev-mentor',
      initials: 'MO',
      avatarUrl: null,
      roles: ['mentor'],
      season: 'Season One',
      status: 'active',
      attempts: 0,
      interviews: 32,
      lastActiveAt: null,
    };
    vi.mocked(useCurrentUser).mockReturnValue({
      data: currentUser,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useCurrentUser>);
    vi.mocked(useSeasons).mockReturnValue({
      data: { items: [] },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useSeasons>);
    vi.mocked(useUserProfile).mockReturnValue({
      data: mentor,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useUserProfile>);
    vi.mocked(useUserAttempts).mockReturnValue({
      data: { items: [] },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useUserAttempts>);

    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/people/dev-mentor']}>
          <Routes>
            <Route path="/people/:slug" element={<ProfilePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Mentor One' })).toBeVisible();
    expect(
      screen.queryByRole('region', { name: 'Recent Activity' }),
    ).not.toBeInTheDocument();
    expect(useUserAttempts).toHaveBeenCalledWith('user-2', false);
  });

  it('hides the student badge for graduates and mentors while keeping the activity chart for graduates', () => {
    const graduateMentor: Person = {
      id: 'user-3',
      name: 'Dev Student',
      slug: 'dev-student',
      initials: 'DS',
      avatarUrl: null,
      roles: ['mentor', 'student', 'graduate'],
      season: 'Season One',
      status: 'active',
      attempts: 12,
      interviews: 6,
      lastActiveAt: null,
    };
    vi.mocked(useCurrentUser).mockReturnValue({
      data: currentUser,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useCurrentUser>);
    vi.mocked(useSeasons).mockReturnValue({
      data: { items: [] },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useSeasons>);
    vi.mocked(useUserProfile).mockReturnValue({
      data: graduateMentor,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useUserProfile>);
    vi.mocked(useUserAttempts).mockReturnValue({
      data: { items: [] },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useUserAttempts>);

    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/people/dev-student']}>
          <Routes>
            <Route path="/people/:slug" element={<ProfilePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText('Mentor', { selector: 'span' })).toBeVisible();
    expect(screen.getByText('Graduate', { selector: 'span' })).toBeVisible();
    expect(
      screen.queryByText('Student', { selector: 'span' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Recent Activity' }),
    ).toBeInTheDocument();
  });
});

describe('basic profiles', () => {
  it('loads without season data and only exposes basic profile fields', async () => {
    const nonmember = {
      ...currentUser,
      seasonRoles: [],
      alumni: false,
    };
    vi.mocked(useCurrentUser).mockReturnValue({
      data: nonmember,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useCurrentUser>);
    vi.mocked(useSeasons).mockReturnValue({
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useSeasons>);
    vi.mocked(useUserProfile).mockReturnValue({
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useUserProfile>);
    vi.mocked(useUserAttempts).mockReturnValue({
      data: { items: [] },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useUserAttempts>);

    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/profile']}>
          <ProfilePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Member One' }),
    ).toBeVisible();
    expect(screen.queryByText('Program participation')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Recent Activity' }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /edit profile/i }));
    expect(screen.getByLabelText('Name')).toHaveValue('Member One');
    expect(screen.queryByLabelText('Username')).not.toBeInTheDocument();
  });
});

describe('student recent activity charts', () => {
  it('hides the Recent Activity charts for Beginner students', () => {
    vi.mocked(useUserParticipation).mockReturnValueOnce({
      data: {
        items: [
          {
            id: 'enrollment-1',
            seasonId: 'season-1',
            seasonName: 'Season One',
            startAt: '2026-01-01',
            endAt: '2026-12-31',
            role: 'student',
            state: 'active',
            lastStudentLevel: 'beginner',
            periods: [],
          },
        ],
      },
      isLoading: false,
      isError: false,
    } as unknown as ReturnType<typeof useUserParticipation>);

    vi.mocked(useUserAttempts).mockClear();

    renderOwnProfile(currentUser);

    expect(
      screen.queryByRole('region', { name: 'Recent Activity' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'LeetCode per week' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Mock Interviews per week' }),
    ).not.toBeInTheDocument();
    expect(useUserAttempts).toHaveBeenCalledWith('user-1', false);
  });

  it('shows the Recent Activity charts with weekly expected targets once past Beginner', () => {
    renderOwnProfile(currentUser);

    expect(
      screen.getByRole('region', { name: 'LeetCode per week' }),
    ).toHaveTextContent('10 expected');
    expect(
      screen.getByRole('region', { name: 'Mock Interviews per week' }),
    ).toHaveTextContent('4 expected');
  });
});

describe('student weekly goals', () => {
  const student: Person = {
    id: 'user-4',
    name: 'Student Four',
    slug: 'student-four',
    initials: 'SF',
    avatarUrl: null,
    roles: ['student'],
    season: 'Season One',
    status: 'active',
    attempts: 0,
    interviews: 0,
    lastActiveAt: null,
  };

  function renderStudentProfile(viewer: CurrentUser) {
    vi.mocked(useCurrentUser).mockReturnValue({
      data: viewer,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useCurrentUser>);
    vi.mocked(useSeasons).mockReturnValue({
      data: { items: [] },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useSeasons>);
    vi.mocked(useUserProfile).mockReturnValue({
      data: student,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useUserProfile>);
    vi.mocked(useUserAttempts).mockReturnValue({
      data: { items: [] },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useUserAttempts>);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/people/student-four']}>
          <Routes>
            <Route path="/people/:slug" element={<ProfilePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  afterEach(() =>
    vi.mocked(useUserPracticeSettings).mockReturnValue({
      data: undefined,
    } as unknown as ReturnType<typeof useUserPracticeSettings>),
  );

  it("shows a student's own weekly goals to their mentor", () => {
    vi.mocked(useUserPracticeSettings).mockReturnValue({
      data: {
        goalsEnabled: true,
        easyMinutes: 10,
        mediumMinutes: 25,
        hardMinutes: 40,
        weeklyHours: 20,
        weeklyEasy: 4,
        weeklyMedium: 6,
        weeklyHard: 1,
        weeklyMocks: 3,
      },
    } as unknown as ReturnType<typeof useUserPracticeSettings>);
    renderStudentProfile({
      ...currentUser,
      seasonRoles: [
        {
          seasonId: 'season-1',
          seasonSlug: 'season-one',
          role: 'mentor',
          state: 'active',
        },
      ],
    });

    expect(useUserPracticeSettings).toHaveBeenLastCalledWith('user-4', true);
    const goals = screen.getByRole('region', { name: 'Weekly Goals' });
    expect(
      within(goals).getByText('Hours per Week').nextSibling,
    ).toHaveTextContent('20');
    expect(
      within(goals).getByText('LeetCode Attempted per Week').nextSibling,
    ).toHaveTextContent('4Easy6Medium1Hard');
    expect(
      within(goals).getByText('Mock Interviews per Week').nextSibling,
    ).toHaveTextContent('3');
    // The chart's expected lines follow them too.
    expect(
      screen.getByRole('region', { name: 'LeetCode per week' }),
    ).toHaveTextContent('11 expected');
  });

  it("doesn't ask for another student's goals", () => {
    renderStudentProfile(currentUser);

    expect(useUserPracticeSettings).toHaveBeenLastCalledWith('user-4', false);
    expect(
      screen.queryByRole('region', { name: 'Weekly Goals' }),
    ).not.toBeInTheDocument();
  });
});
