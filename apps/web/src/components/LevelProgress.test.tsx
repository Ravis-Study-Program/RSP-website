import { render, screen, within } from '@testing-library/react';

import { LevelProgressSection } from '@/components/LevelProgress';
import type { LevelCounts } from '@/levelProgress';

const zeroCounts: LevelCounts = {
  easy: 0,
  medium: 0,
  hard: 0,
  received: 0,
  given: 0,
};

function cardFor(label: string) {
  const card = screen.getByText(label).closest('[data-slot="card"]');
  if (!card) throw new Error(`Missing card for ${label}`);
  return card as HTMLElement;
}

describe('LevelProgressSection', () => {
  it('keeps Beginner open and unticked for a Beginner student', () => {
    render(<LevelProgressSection level="beginner" counts={zeroCounts} />);

    const beginner = cardFor('Beginner');
    expect(beginner).toHaveTextContent('Beginner, current level');
    expect(beginner).not.toHaveTextContent(', completed');
    expect(
      within(beginner).getByText(
        'Complete the reading and implementation list to reach Novice.',
      ),
    ).toBeVisible();

    for (const later of ['Novice', 'Intermediate', 'Advanced']) {
      const card = cardFor(later);
      expect(card).not.toHaveTextContent(', current level');
      expect(card).not.toHaveTextContent(', completed');
      expect(
        within(card).queryByText(/reading and implementation list/i),
      ).not.toBeInTheDocument();
    }
  });

  it('marks Beginner completed and shows Intermediate progress inside Novice', () => {
    render(
      <LevelProgressSection
        level="novice"
        counts={{ easy: 10, medium: 5, hard: 2, received: 3, given: 4 }}
      />,
    );

    const beginner = cardFor('Beginner');
    expect(beginner).toHaveTextContent('Beginner, completed');
    expect(beginner).not.toHaveTextContent(', current level');

    const novice = cardFor('Novice');
    expect(novice).toHaveTextContent('Novice, current level');
    expect(novice).not.toHaveTextContent(', completed');
    expect(
      within(novice).getByRole('meter', { name: 'LeetCode' }),
    ).toHaveAttribute('aria-valuenow', '17');
    expect(
      within(novice).getByRole('meter', { name: 'LeetCode' }),
    ).toHaveAttribute('aria-valuemax', '50');
    expect(
      within(novice).getByRole('meter', { name: 'Mock Interviews' }),
    ).toHaveAttribute('aria-valuenow', '7');
    expect(
      within(novice).getByRole('meter', { name: 'Mock Interviews' }),
    ).toHaveAttribute('aria-valuemax', '20');

    expect(cardFor('Intermediate')).not.toHaveTextContent(', completed');
    expect(cardFor('Advanced')).not.toHaveTextContent(', completed');
  });

  it('marks Beginner and Novice completed and shows Advanced progress inside Intermediate', () => {
    render(<LevelProgressSection level="intermediate" counts={zeroCounts} />);

    expect(cardFor('Beginner')).toHaveTextContent('Beginner, completed');
    expect(cardFor('Novice')).toHaveTextContent('Novice, completed');

    const intermediate = cardFor('Intermediate');
    expect(intermediate).toHaveTextContent('Intermediate, current level');
    expect(intermediate).not.toHaveTextContent(', completed');
    expect(
      within(intermediate).getByRole('meter', { name: 'LeetCode' }),
    ).toHaveAttribute('aria-valuemax', '100');
    expect(
      within(intermediate).getByRole('meter', { name: 'Mock Interviews' }),
    ).toHaveAttribute('aria-valuemax', '40');

    expect(cardFor('Advanced')).not.toHaveTextContent(', completed');
  });

  it('marks every level completed once the student reaches Advanced', () => {
    render(<LevelProgressSection level="advanced" counts={zeroCounts} />);

    for (const label of ['Beginner', 'Novice', 'Intermediate', 'Advanced']) {
      expect(cardFor(label)).toHaveTextContent(', completed');
    }
    expect(cardFor('Advanced')).toHaveTextContent(
      'Advanced, current level, completed',
    );
    expect(screen.queryByRole('meter')).not.toBeInTheDocument();
  });
});
