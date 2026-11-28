import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

import {
  MockInterviewTable,
  type MockView,
} from '@/pages/MockInterviewsPage';
import type { MockInterview, Person } from '@/types';

function makePerson(id: string, name: string): Person {
  return {
    id,
    name,
    slug: id,
    initials: name
      .split(' ')
      .map((part) => part[0])
      .join(''),
    avatarUrl: null,
    roles: ['student'],
    season: 'Season One',
    status: 'active',
    attempts: 0,
    interviews: 0,
    lastActiveAt: null,
  };
}

const viewer = makePerson('viewer', 'Avery Example');
const interviewer = makePerson('mentor', 'Noah Williams');
const interviewee = makePerson('mentee', 'Amelia Chen');

const receivedMock: MockInterview = {
  id: 'mock-received',
  interviewer,
  interviewee: viewer,
  season: 'Season One',
  occurredAt: '2026-08-12T03:00:00Z',
  durationMinutes: 60,
  notes: '<p>Good job.</p>',
  intervieweeNotes: '<p>Review edge cases.</p>',
  reviewStatus: 'pending',
  rounds: [
    {
      id: 'round-received',
      type: 'behavioural',
      apiType: 'behavioural',
      title: 'Behavioural round',
      score: 7,
      scores: { behavioural: 7 },
      notes: '<p>Clear story.</p>',
      reviewed: false,
      intervieweeComment: '',
    },
  ],
};

const givenMock: MockInterview = {
  id: 'mock-given',
  interviewer: viewer,
  interviewee,
  season: 'Season One',
  occurredAt: '2026-08-13T03:00:00Z',
  durationMinutes: 45,
  notes: '<p>Strong coding.</p>',
  intervieweeNotes: '',
  reviewStatus: 'reviewed',
  rounds: [
    {
      id: 'round-given',
      type: 'technical',
      apiType: 'custom',
      title: 'Graph traversal',
      score: 8,
      scores: { custom: 8 },
      notes: '<p>Good BFS.</p>',
      reviewed: true,
      intervieweeComment: '',
    },
  ],
};

function renderTable(view: MockView, mocks: MockInterview[]) {
  return render(
    <MemoryRouter>
      <MockInterviewTable
        view={view}
        onViewChange={vi.fn()}
        mocks={mocks}
        subjectId={viewer.id}
        viewerId={viewer.id}
        onChanged={vi.fn()}
        ariaLabel="Mock interviews"
        emptyTitle="No Mock Interviews"
      />
    </MemoryRouter>,
  );
}

describe('MockInterviewTable reviewed visibility', () => {
  it('shows a dash instead of a checkbox for given rows in All, and hides reviewed in given details', async () => {
    const user = userEvent.setup();
    renderTable('all', [givenMock, receivedMock]);

    const table = screen.getByRole('region', { name: 'Mock interviews' });
    expect(
      within(table).getByRole('columnheader', { name: 'Reviewed' }),
    ).toBeInTheDocument();

    const givenRow = within(table).getByRole('row', { name: /Amelia Chen/ });
    expect(within(givenRow).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(within(givenRow).getByText('—')).toBeInTheDocument();

    const receivedRow = within(table).getByRole('row', {
      name: /Noah Williams/,
    });
    expect(
      within(receivedRow).getByRole('checkbox', { name: /every round/ }),
    ).toBeInTheDocument();

    // Expanding the given interview omits the Reviewed column and checkboxes.
    await user.click(
      within(givenRow).getByRole('button', {
        name: 'Show details for Amelia Chen',
      }),
    );
    const details = within(table).getByRole('region', {
      name: 'Rounds and review',
    });
    expect(
      within(details).queryByRole('heading', { name: 'Reviewed' }),
    ).not.toBeInTheDocument();
    expect(within(details).queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('omits the Reviewed column and detail checkboxes completely in Given', async () => {
    const user = userEvent.setup();
    renderTable('given', [givenMock]);

    const table = screen.getByRole('region', { name: 'Mock interviews' });
    expect(
      within(table).queryByRole('columnheader', { name: 'Reviewed' }),
    ).not.toBeInTheDocument();
    expect(within(table).queryByRole('checkbox')).not.toBeInTheDocument();

    await user.click(
      within(table).getByRole('button', {
        name: 'Show details for Amelia Chen',
      }),
    );
    const details = within(table).getByRole('region', {
      name: 'Rounds and review',
    });
    expect(
      within(details).queryByRole('heading', { name: 'Reviewed' }),
    ).not.toBeInTheDocument();
    expect(within(details).queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
