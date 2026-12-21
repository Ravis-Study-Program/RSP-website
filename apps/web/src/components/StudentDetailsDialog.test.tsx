import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { apiRequest } from '@/api/client';
import { StudentDetailsDialog } from '@/components/StudentDetailsDialog';
import type { Person } from '@/types';

vi.mock('@/api/client', () => ({ apiRequest: vi.fn() }));
vi.mock('@/api/queries', () => ({
  demoMode: false,
  demoStudentRequirements: new Map(),
  usePracticeSettings: () => ({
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
  }),
}));

/** A field in one of the dialog's groups, which share labels like "Easy". */
const field = (group: string, label: string) =>
  within(
    screen.getByRole('group', { name: new RegExp(`^${group}`) }),
  ).getByLabelText(label);

const student: Person = {
  id: 'student',
  name: 'Student Member',
  slug: 'student-member',
  initials: 'SM',
  avatarUrl: null,
  roles: ['student'],
  seasonRole: 'student',
  studentLevel: 'beginner',
  season: 'Season One',
  status: 'active',
  attempts: 0,
  interviews: 0,
  lastActiveAt: null,
  enrollmentId: 'enrollment-student',
  enrollmentState: 'active',
};

const memberPath = '/seasons/season-1/members/enrollment-student';

function renderDialog() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(['season-people', 'season-1'], { items: [student] });
  const onOpenChange = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <StudentDetailsDialog
        seasonId="season-1"
        person={student}
        onChanged={vi.fn()}
        open
        onOpenChange={onOpenChange}
      />
    </QueryClientProvider>,
  );
  return { client, onOpenChange };
}

describe('student details dialog', () => {
  beforeEach(() => vi.mocked(apiRequest).mockReset());

  it("sets a student's level, own goals and weekly targets", async () => {
    vi.mocked(apiRequest).mockImplementation(async (path) =>
      path === `${memberPath}/requirements`
        ? { mediumMinutes: 30, weeklyMedium: 0 }
        : {},
    );
    const user = userEvent.setup();
    const { client, onOpenChange } = renderDialog();
    // Saved values fill the fields, 0 included; blank ones show the
    // program default.
    await waitFor(() =>
      expect(field('Practice Goals', 'Medium')).toHaveValue(30),
    );
    expect(field('Weekly LeetCode', 'Medium')).toHaveValue(0);
    expect(field('Practice Goals', 'Easy')).toHaveAttribute(
      'placeholder',
      '10',
    );
    expect(field('Weekly LeetCode', 'Easy')).toHaveAttribute(
      'placeholder',
      '3',
    );
    expect(screen.getByLabelText('Weekly Hours')).toHaveAttribute(
      'placeholder',
      '30',
    );
    expect(
      screen.getByLabelText('Weekly Mock Interviews (taken or given)'),
    ).toHaveAttribute('placeholder', '4');
    await user.click(screen.getByRole('combobox', { name: 'Student Level' }));
    expect(
      (await screen.findAllByRole('option')).map(
        (option) => option.textContent,
      ),
    ).toEqual(['Beginner', 'Novice', 'Intermediate', 'Advanced']);
    await user.click(await screen.findByRole('option', { name: 'Advanced' }));
    fireEvent.change(field('Practice Goals', 'Easy'), {
      target: { value: '15' },
    });
    fireEvent.change(screen.getByLabelText('Weekly Hours'), {
      target: { value: '20' },
    });
    fireEvent.change(field('Weekly LeetCode', 'Hard'), {
      target: { value: '4' },
    });
    fireEvent.change(
      screen.getByLabelText('Weekly Mock Interviews (taken or given)'),
      {
        target: { value: '3' },
      },
    );
    await user.click(screen.getByRole('button', { name: 'Save Details' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(apiRequest).toHaveBeenCalledWith(`${memberPath}/student-level`, {
      method: 'PATCH',
      body: JSON.stringify({ studentLevel: 'advanced' }),
    });
    expect(apiRequest).toHaveBeenCalledWith(`${memberPath}/requirements`, {
      method: 'PUT',
      body: JSON.stringify({
        easyMinutes: 15,
        mediumMinutes: 30,
        hardMinutes: null,
        weeklyHours: 20,
        weeklyEasy: null,
        weeklyMedium: 0,
        weeklyHard: 4,
        weeklyMocks: 3,
      }),
    });
    expect(client.getQueryData(['season-people', 'season-1'])).toEqual({
      items: [{ ...student, studentLevel: 'advanced' }],
    });
  });

  it("changes a student's name and username, which they can't themselves", async () => {
    vi.mocked(apiRequest).mockImplementation(async (path, options) =>
      path === `${memberPath}/profile`
        ? (JSON.parse(String(options?.body)) as object)
        : {},
    );
    const user = userEvent.setup();
    const { client, onOpenChange } = renderDialog();
    const name = screen.getByLabelText('Name');
    const username = screen.getByLabelText('Username');
    expect(name).toHaveValue('Student Member');
    expect(username).toHaveValue('student-member');
    expect(
      screen.getByText('Students can’t change their own name or username.'),
    ).toBeInTheDocument();

    await user.clear(username);
    await user.type(username, 'not valid');
    expect(
      screen.getByText(
        'Use 2–50 lowercase letters, numbers and single hyphens.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save Details' })).toBeDisabled();

    await user.clear(name);
    await user.type(name, 'Renamed Student');
    await user.clear(username);
    await user.type(username, 'Renamed-Student');
    await user.click(screen.getByRole('button', { name: 'Save Details' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(apiRequest).toHaveBeenCalledWith(`${memberPath}/profile`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: 'Renamed Student',
        slug: 'renamed-student',
      }),
    });
    // Nothing else changed, so nothing else is saved.
    expect(apiRequest).not.toHaveBeenCalledWith(
      `${memberPath}/student-level`,
      expect.anything(),
    );
    expect(client.getQueryData(['season-people', 'season-1'])).toEqual({
      items: [{ ...student, name: 'Renamed Student', slug: 'renamed-student' }],
    });
  });

  it('refuses out-of-range values and shows an API error', async () => {
    vi.mocked(apiRequest).mockImplementation(async (_path, options) => {
      if (options?.method === 'PUT') throw new Error('The season has closed.');
      return {};
    });
    const user = userEvent.setup();
    renderDialog();
    const hours = screen.getByLabelText('Weekly Hours');
    await waitFor(() => expect(hours).toBeEnabled());
    fireEvent.change(hours, { target: { value: '200' } });
    expect(screen.getByRole('button', { name: 'Save Details' })).toBeDisabled();
    fireEvent.change(hours, { target: { value: '25' } });
    const mocks = screen.getByLabelText(
      'Weekly Mock Interviews (taken or given)',
    );
    fireEvent.change(mocks, { target: { value: '51' } });
    expect(screen.getByRole('button', { name: 'Save Details' })).toBeDisabled();
    fireEvent.change(mocks, { target: { value: '0' } });
    await user.click(screen.getByRole('button', { name: 'Save Details' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The season has closed.',
    );
  });
});
