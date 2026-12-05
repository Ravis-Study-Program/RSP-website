import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider } from 'react-router-dom';

import { createTestRouter } from '@/App';
import { resetDemoAnnouncements } from '@/data/announcementsDemo';

vi.mock('@/components/RichTextEditor', () => ({
  RichTextEditor: ({
    id,
    label,
    value,
    onChange,
  }: {
    id: string;
    label: string;
    value: string;
    onChange: (value: string) => void;
  }) => (
    <div>
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  ),
}));

function renderAt(path = '/announcements') {
  const router = createTestRouter([path]);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

beforeEach(() => {
  resetDemoAnnouncements();
});

afterEach(() => {
  localStorage.removeItem('rsp-demo-auth-state');
  localStorage.removeItem('rsp-demo-role');
  resetDemoAnnouncements();
});

describe('Announcements', () => {
  it('shows unread bell badge only for targeted messages and enforces redo-until-perfect MCQ', async () => {
    localStorage.setItem('rsp-demo-role', 'student');
    renderAt('/announcements');

    expect(
      await screen.findByRole('heading', { name: 'Announcements' }),
    ).toBeVisible();

    // Student is targeted by the pinned Kickoff Quiz, the All Members button notice,
    // and the All Members FYI-only notice (3).
    // Mentor and Graduate posts are visible in the list, without an Action Needed badge.
    const badge = await screen.findByTestId('announcements-unread-badge');
    expect(badge).toHaveTextContent('3');
    expect(screen.getByText('Mentor Marking Cadence for Week 1')).toBeVisible();
    expect(
      screen.queryByTestId(
        'announcement-action-00000000-0000-7000-8000-00000000a002',
      ),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId(
        'announcement-action-00000000-0000-7000-8000-00000000a001',
      ),
    ).toHaveTextContent('Action Needed');

    // Submit 2 right and 1 wrong on the 3-question quiz.
    await userEvent.click(
      screen.getByLabelText('Sunday at 2:00 PM Adelaide time'),
    );
    await userEvent.click(screen.getByLabelText('Sunday at 5:00 PM'));
    await userEvent.click(screen.getByLabelText('30 hours per week'));
    await userEvent.click(
      screen.getByRole('button', { name: 'Submit Answers' }),
    );

    expect(
      await screen.findByText(
        '2 of 3 correct. Re-read the announcement and try again.',
      ),
    ).toBeVisible();
    // Answers must be cleared so the student must redo every question.
    expect(
      screen.getByLabelText('Sunday at 2:00 PM Adelaide time'),
    ).not.toBeChecked();
    expect(
      screen.getByRole('button', { name: 'Submit Answers' }),
    ).toBeDisabled();

    // Now answer all 3 correctly.
    await userEvent.click(
      screen.getByLabelText('Sunday at 2:00 PM Adelaide time'),
    );
    await userEvent.click(
      screen.getByLabelText('Monday at 11:59 PM Adelaide time'),
    );
    await userEvent.click(screen.getByLabelText('30 hours per week'));
    await userEvent.click(
      screen.getByRole('button', { name: 'Submit Answers' }),
    );

    expect(await screen.findByText(/Acknowledged on /)).toBeVisible();
    await waitFor(() =>
      expect(
        screen.getByTestId('announcements-unread-badge'),
      ).toHaveTextContent('2'),
    );

    // Opening the FYI-only (ackMode = none) announcement shows no ack form and
    // automatically marks it read, dropping the unread badge from 2 to 1.
    await userEvent.click(
      screen.getByRole('link', {
        name: /Past Seminar Slides & Study Room Index Updated/,
      }),
    );
    expect(await screen.findByText(/This is an FYI-only update/)).toBeVisible();
    expect(
      screen.queryByRole('region', { name: 'Acknowledgement Required' }),
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByTestId('announcements-unread-badge'),
      ).toHaveTextContent('1'),
    );
  });

  it('verifies hidden keyword for targeted mentors and reaction icon for graduates', async () => {
    localStorage.setItem('rsp-demo-role', 'mentor');
    renderAt('/announcements/00000000-0000-7000-8000-00000000a002');

    const keywordInput = await screen.findByLabelText('Confirmation Keyword');
    fireEvent.change(keywordInput, { target: { value: 'bubblesort' } });
    await userEvent.click(
      screen.getByRole('button', { name: 'Confirm Keyword' }),
    );
    expect(
      await screen.findByText(
        'That keyword does not match. Check the announcement and try again.',
      ),
    ).toBeVisible();

    fireEvent.change(keywordInput, { target: { value: 'MergeSort' } });
    await userEvent.click(
      screen.getByRole('button', { name: 'Confirm Keyword' }),
    );
    expect(await screen.findByText(/Acknowledged on /)).toBeVisible();
  });

  it('verifies reaction icon acknowledgement for graduates', async () => {
    localStorage.setItem('rsp-demo-role', 'graduate');
    renderAt('/announcements/00000000-0000-7000-8000-00000000a003');

    await userEvent.click(await screen.findByRole('button', { name: 'Star' }));
    expect(
      await screen.findByText(
        'Not that icon. Re-read the announcement to find the right reaction.',
      ),
    ).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Rocket' }));
    expect(await screen.findByText(/Acknowledged on /)).toBeVisible();
  });

  it('lets directors inspect delivery reports and publish new announcements with optional email', async () => {
    localStorage.setItem('rsp-demo-role', 'director');
    renderAt('/announcements');

    expect(
      await screen.findByRole('heading', { name: 'Delivery Report' }),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole('button', { name: /View Recipients/ }),
    );
    expect(await screen.findByText('Jordan Student')).toBeVisible();
    expect(screen.getByText('Samira Patel')).toBeVisible();

    // Open New Announcement dialog and publish a post with email enabled.
    await userEvent.click(
      screen.getByRole('button', { name: 'New Announcement' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'New Announcement',
    });
    fireEvent.change(within(dialog).getByLabelText('Title'), {
      target: { value: 'Mid-Season Check-In' },
    });
    fireEvent.change(within(dialog).getByLabelText('Message'), {
      target: { value: '<p>Please prepare your questions for Week 6.</p>' },
    });
    await userEvent.click(
      within(dialog).getByRole('checkbox', {
        name: 'Email targeted members to check their RSP inbox',
      }),
    );
    fireEvent.change(within(dialog).getByLabelText(/Email Note/), {
      target: { value: 'Check this before Sunday.' },
    });
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Publish Announcement' }),
    );

    expect(
      await screen.findByText(
        /Announcement published\. Email notifications queued/,
      ),
    ).toBeVisible();
    expect(
      await screen.findByRole('heading', { name: 'Mid-Season Check-In' }),
    ).toBeVisible();
  });

  it('scopes coordinators to their own open season without global target checkboxes', async () => {
    localStorage.setItem('rsp-demo-role', 'coordinator');
    renderAt('/announcements');

    await userEvent.click(
      await screen.findByRole('button', { name: 'New Announcement' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'New Announcement',
    });
    expect(
      within(dialog).queryByText(
        'All members (active members, graduates and staff)',
      ),
    ).not.toBeInTheDocument();
    expect(
      await within(dialog).findByText('Summer 2025/26 (Students)'),
    ).toBeVisible();
  });
});
