import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';

import { PracticeAnalytics } from './PracticeAnalytics';
import type { Attempt } from '@/types';

vi.mock('@/api/queries', () => ({
  usePracticeGoals: () => ({ Easy: 10, Medium: 25, Hard: 40 }),
}));

const attempts: Attempt[] = [
  {
    id: 'a1',
    problemId: 'lc_1',
    problem: 'Two Sum',
    difficulty: 'Easy',
    category: 'Hash maps',
    outcome: 'solved',
    reviewed: false,
    minutes: 9,
    attemptedAt: '2025-12-04T04:20:00Z',
    notes: '',
  },
  {
    id: 'a2',
    problemId: 'lc_56',
    problem: 'Merge Intervals',
    difficulty: 'Medium',
    category: 'Intervals',
    outcome: 'unsolved',
    reviewed: false,
    minutes: 47,
    attemptedAt: '2025-12-09T08:05:00Z',
    notes: '',
  },
  {
    id: 'a3',
    problemId: 'lc_242',
    problem: 'Valid Anagram',
    difficulty: 'Easy',
    category: 'Hash maps',
    outcome: 'unsolved',
    reviewed: false,
    minutes: 18,
    attemptedAt: '2025-12-13T05:40:00Z',
    notes: '',
  },
  {
    id: 'a4',
    problemId: 'lc_102',
    problem: 'Binary Tree Level Order Traversal',
    difficulty: 'Medium',
    category: 'Trees',
    outcome: 'solved',
    reviewed: true,
    minutes: 31,
    attemptedAt: '2025-12-16T09:15:00Z',
    notes: '',
  },
  {
    id: 'a5',
    problemId: 'lc_83',
    problem: 'Remove Duplicates from Sorted List',
    difficulty: 'Easy',
    category: 'Linked lists',
    outcome: 'solved',
    reviewed: true,
    minutes: 13,
    attemptedAt: '2025-12-17T10:00:00Z',
    notes: '',
  },
  {
    id: 'a6',
    problemId: 'lc_4',
    problem: 'Median of Two Sorted Arrays',
    difficulty: 'Hard',
    category: 'Binary search',
    outcome: 'solved',
    reviewed: true,
    minutes: 52,
    attemptedAt: '2025-12-18T11:00:00Z',
    notes: '',
  },
];

describe('PracticeAnalytics', () => {
  it('shows each hovered dot’s own problem in the Time by Difficulty tooltip', () => {
    render(<PracticeAnalytics attempts={attempts} />);

    const card = screen.getByRole('region', { name: 'Time by difficulty' });
    const dots = card.querySelectorAll('.recharts-scatter-symbol');
    expect(dots).toHaveLength(attempts.length);

    for (const [index, attempt] of attempts.entries()) {
      fireEvent.mouseEnter(dots[index]!);
      expect(within(card).getByText(attempt.problem)).toBeInTheDocument();
      expect(
        within(card).getByText(
          new RegExp(`${attempt.difficulty} · ${attempt.minutes} min`),
        ),
      ).toBeInTheDocument();
      fireEvent.mouseLeave(dots[index]!);
    }
  });

  it('styles solved attempts filled and unsolved attempts hollow by difficulty', () => {
    render(<PracticeAnalytics attempts={attempts} />);

    const card = screen.getByRole('region', { name: 'Time by difficulty' });
    const paths = card.querySelectorAll('path.recharts-symbols');
    expect(paths).toHaveLength(attempts.length);

    expect(paths[0]).toHaveAttribute('fill', 'var(--chart-easy)');
    expect(paths[0]).not.toHaveAttribute('stroke');

    expect(paths[1]).toHaveAttribute('fill', 'var(--surface)');
    expect(paths[1]).toHaveAttribute('stroke', 'var(--chart-medium)');

    expect(paths[2]).toHaveAttribute('fill', 'var(--surface)');
    expect(paths[2]).toHaveAttribute('stroke', 'var(--chart-easy)');

    expect(paths[3]).toHaveAttribute('fill', 'var(--chart-medium)');
    expect(paths[3]).not.toHaveAttribute('stroke');

    expect(paths[4]).toHaveAttribute('fill', 'var(--chart-easy)');
    expect(paths[4]).not.toHaveAttribute('stroke');

    expect(paths[5]).toHaveAttribute('fill', 'var(--chart-hard)');
    expect(paths[5]).not.toHaveAttribute('stroke');
  });
});
