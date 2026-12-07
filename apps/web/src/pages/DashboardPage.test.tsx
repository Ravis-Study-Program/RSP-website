import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import {
  useAttempts,
  useCurrentUser,
  useMockInterviewSummary,
  useSeasonEnrollments,
  useSeasonPeople,
  useSeasonWeeks,
  useSeasons,
  useUserParticipation,
} from '@/api/queries';
import { DashboardPage } from '@/pages/DashboardPage';
import type { CurrentUser } from '@/types';

vi.mock('@/components/MondayUpdateReminder', () => ({
  MondayUpdateReminder: () => null,
}));

vi.mock('@/api/queries', () => ({
  useAttempts: vi.fn(),
  useCurrentUser: vi.fn(),
  useMockInterviewSummary: vi.fn(),
  useSeasonEnrollments: vi.fn(),
  useSeasonPeople: vi.fn(),
  useSeasonWeeks: vi.fn(),
  useSeasons: vi.fn(),
  useUserParticipation: vi.fn(),
  useWeeklyTargets: () => ({
    hours: 30,
    easy: 3,
    medium: 5,
    hard: 2,
    mocks: 4,
  }),
}));

const studentUser: CurrentUser = {
  id: 'user-1',
  name: 'Avery Example',
  slug: 'avery-example',
  avatarUrl: null,
  email: 'avery@example.test',
  timezone: 'Australia/Adelaide',
  timezoneConfigured: true,
  emailVerified: true,
  mfaVerified: false,
  accountState: 'active',
  globalRoles: [],
  seasonRoles: [
    {
      seasonId: 'season-1',
      seasonSlug: 'summer-2026-27',
      role: 'student',
      state: 'active',
    },
  ],
  alumni: false,
  attemptCount: 0,
  mockInterviewCount: 0,
};

function renderDashboard({
  lastStudentLevel,
  participationLoading = false,
}: {
  lastStudentLevel?: 'beginner' | 'novice' | 'intermediate' | 'advanced';
  participationLoading?: boolean;
}) {
  vi.mocked(useCurrentUser).mockReturnValue({
    data: studentUser,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useCurrentUser>);
  vi.mocked(useSeasons).mockReturnValue({
    data: {
      items: [
        {
          id: 'season-1',
          slug: 'summer-2026-27',
          name: 'Summer 2026/27',
          status: 'open',
          startsAt: '2026-11-16T00:00:00Z',
          endsAt: '2027-02-28T23:59:59Z',
        },
      ],
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useSeasons>);
  vi.mocked(useAttempts).mockReturnValue({
    data: { items: [], totalCount: 0 },
    isLoading: false,
    isError: false,
  } as unknown as ReturnType<typeof useAttempts>);
  vi.mocked(useMockInterviewSummary).mockReturnValue({
    data: { total: 0, received: 0, given: 0, reviewed: 0, days: [] },
    isLoading: false,
    isError: false,
  } as unknown as ReturnType<typeof useMockInterviewSummary>);
  vi.mocked(useSeasonPeople).mockReturnValue({
    data: { items: [] },
    isLoading: false,
    isError: false,
  } as unknown as ReturnType<typeof useSeasonPeople>);
  vi.mocked(useSeasonWeeks).mockReturnValue({
    data: { items: [] },
    isLoading: false,
    isError: false,
  } as unknown as ReturnType<typeof useSeasonWeeks>);
  vi.mocked(useSeasonEnrollments).mockReturnValue({
    data: { items: [] },
    isLoading: false,
    isError: false,
  } as unknown as ReturnType<typeof useSeasonEnrollments>);
  vi.mocked(useUserParticipation).mockReturnValue({
    data: lastStudentLevel
      ? {
          items: [
            {
              id: 'enrollment-1',
              seasonId: 'season-1',
              seasonName: 'Summer 2026/27',
              startAt: '2026-11-16',
              endAt: '2027-02-28',
              role: 'student',
              state: 'active',
              lastStudentLevel,
              periods: [],
            },
          ],
        }
      : undefined,
    isLoading: participationLoading,
    isError: false,
  } as unknown as ReturnType<typeof useUserParticipation>);

  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/dashboard']}>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('DashboardPage recent activity graphs', () => {
  it('hides the Recent Activity graphs for Beginner students', () => {
    renderDashboard({ lastStudentLevel: 'beginner' });

    expect(
      screen.queryByRole('heading', { name: 'Your Recent Activity' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'LeetCode per week' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Mock Interviews per week' }),
    ).not.toBeInTheDocument();
  });

  it('does not flash the Recent Activity graphs while student level participation is loading', () => {
    renderDashboard({ participationLoading: true });

    expect(
      screen.queryByRole('heading', { name: 'Your Recent Activity' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'LeetCode per week' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Mock Interviews per week' }),
    ).not.toBeInTheDocument();
  });

  it('shows the Recent Activity graphs with 10 LeetCode and 4 mock expected lines for Novice students', () => {
    renderDashboard({ lastStudentLevel: 'novice' });

    expect(
      screen.getByRole('heading', { name: 'Your Recent Activity' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'LeetCode per week' }),
    ).toHaveTextContent('10 expected');
    expect(
      screen.getByRole('region', { name: 'Mock Interviews per week' }),
    ).toHaveTextContent('4 expected');
  });
});
