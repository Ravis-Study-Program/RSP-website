import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import {
  useJobActions,
  useJobPositions,
  useJobReferralBoard,
  useJobReferralCounts,
} from '@/api/jobs';
import { Referrals } from '@/components/Referrals';

vi.mock('@/api/jobs', () => ({
  useJobActions: vi.fn(() => vi.fn()),
  useJobCompanies: vi.fn(() => ({ data: [], isError: false })),
  useJobPositions: vi.fn(),
  useJobReferralBoard: vi.fn(),
  useJobReferralCandidates: vi.fn(() => ({ data: [], isPending: false })),
  useJobReferralCounts: vi.fn(),
}));

const longEligibility =
  'Basic Qualifications - 2+ years of leading multiple Agile teams concurrently or at scale experience - 7+ years of leading and delivering enterprise-level IT engagements experience - Bachelor’s degree in STEM field';

describe('Referrals request table', () => {
  it('truncates long eligibility requirements and locations while keeping full text in tooltips', () => {
    vi.mocked(useJobReferralBoard).mockReturnValue({
      data: {
        profile: { resumeUrl: 'https://example.org/resume.pdf', reason: 'Hi' },
        requests: [],
        companies: [],
      },
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useJobReferralBoard>);
    vi.mocked(useJobPositions).mockReturnValue({
      data: [
        {
          id: 'pos-amazon',
          company: { id: 'co-amazon', name: 'Amazon', category: 'faang' },
          title: 'Strategic Program Manager, AWS Professional Services',
          jobType: 'experienced',
          eligibility: longEligibility,
          applicationUrl: 'https://amazon.jobs/example',
          locations: ['Sydney', 'NSW', 'AWS'],
          notes: '',
          status: 'open',
          createdAt: '2026-11-29T00:00:00Z',
        },
      ],
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useJobPositions>);
    vi.mocked(useJobReferralCounts).mockReturnValue({
      data: [{ companyId: 'co-amazon', count: 0 }],
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useJobReferralCounts>);
    vi.mocked(useJobActions).mockReturnValue(vi.fn());

    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/jobs/referrals']}>
          <Referrals
            userId="user-1"
            refer={false}
            canRefer={false}
            toolbarLead={null}
            layout={(_actions, content) => <>{content}</>}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const table = screen.getByRole('table', {
      name: /Open positions for referrals/i,
    });
    const eligibilityText = within(table).getByText(longEligibility);
    expect(eligibilityText).toHaveClass('truncate');
    expect(eligibilityText).toHaveAttribute('title', longEligibility);
    expect(eligibilityText.closest('td')).toHaveClass(
      'overflow-hidden',
      'text-ellipsis',
    );
    expect(eligibilityText.closest('td')).not.toHaveClass('whitespace-normal');

    const locationsText = within(table).getByText('Sydney, NSW, AWS');
    expect(locationsText).toHaveClass('truncate');
    expect(locationsText).toHaveAttribute('title', 'Sydney, NSW, AWS');
    expect(locationsText.closest('td')).not.toHaveClass('whitespace-normal');
  });
});
