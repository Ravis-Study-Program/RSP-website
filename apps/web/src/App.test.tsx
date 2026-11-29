import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import { RouterProvider } from 'react-router-dom';

import { createTestRouter } from '@/App';
import { demoUser } from '@/data/demo';
import type { CurrentUser } from '@/types';

const routeTimeout = { timeout: 5_000 };

function renderRoute(path: string, user?: CurrentUser) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (user) client.setQueryData(['me'], user);
  const router = createTestRouter([path]);
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

describe('application routes', () => {
  const beginner: CurrentUser = {
    ...demoUser,
    globalRoles: [],
    alumni: false,
    practiceEnabled: false,
    seasonRoles: [
      { ...demoUser.seasonRoles[0], role: 'student', state: 'active' },
    ],
  };

  it.each([
    '/leetcode',
    '/mock-interviews',
    '/seasons/summer-2025-26/leetcode',
    '/seasons/summer-2025-26/mock-interviews',
    '/seasons/summer-2025-26/LeetCode/',
    '/practice',
  ])('blocks beginner access to %s', async (path) => {
    const router = renderRoute(path, beginner);
    expect(
      await screen.findByRole(
        'heading',
        { name: 'You Do Not Have Access' },
        routeTimeout,
      ),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe('/forbidden');
  });

  it('keeps the beginner dashboard without practice shortcuts', async () => {
    vi.stubEnv('VITE_DEMO_ROLE', 'beginner');
    try {
      renderRoute('/dashboard');
      expect(
        await screen.findByRole('heading', { name: /welcome/i }, routeTimeout),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: 'Continue LeetCode' }),
      ).toBeNull();
      expect(
        screen.queryByRole('link', { name: 'Mock Interviews' }),
      ).toBeNull();
      expect(screen.queryByText('Your Recent Activity')).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('renders the role-aware dashboard', async () => {
    renderRoute('/dashboard');
    expect(
      await screen.findByRole('heading', { name: /welcome/i }, routeTimeout),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('navigation', { name: /primary/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Workspace' })).toBeNull();
    const navigation = within(
      screen.getByRole('navigation', { name: /primary/i }),
    );
    expect(navigation.getByRole('link', { name: 'LeetCode' })).toHaveAttribute(
      'href',
      '/leetcode',
    );
    expect(
      navigation.getByRole('link', { name: 'Mock Interviews' }),
    ).toHaveAttribute('href', '/mock-interviews');
    expect(
      navigation.getByRole('link', { name: 'Administration' }),
    ).toBeInTheDocument();
  });

  it('redirects former members from the site root to the dashboard', async () => {
    window.localStorage.setItem('rsp-demo-role', 'former_member');
    const router = renderRoute('/');
    expect(
      await screen.findByRole('heading', { name: /welcome/i }, routeTimeout),
    ).toBeInTheDocument();
    await waitFor(
      () => expect(router.state.location.pathname).toBe('/dashboard'),
      routeTimeout,
    );
    window.localStorage.removeItem('rsp-demo-role');
  });

  it('redirects the old practice route to leetcode', async () => {
    const router = renderRoute('/practice');
    expect(
      await screen.findByRole(
        'heading',
        { name: 'LeetCode Practice' },
        routeTimeout,
      ),
    ).toBeInTheDocument();
    await waitFor(
      () => expect(router.state.location.pathname).toBe('/leetcode'),
      routeTimeout,
    );
  });

  it('redirects old season user routes to people', async () => {
    const router = renderRoute('/seasons/summer-2025-26/users');
    expect(
      await screen.findByRole('heading', { name: 'People' }, routeTimeout),
    ).toBeInTheDocument();
    await waitFor(
      () =>
        expect(router.state.location.pathname).toBe(
          '/seasons/summer-2025-26/people',
        ),
      routeTimeout,
    );
  });

  it.each([
    '/profile?user=amelia-chen',
    '/seasons/summer-2025-26/profile?user=amelia-chen',
  ])(
    'redirects legacy profile queries to the canonical public profile',
    async (path) => {
      const router = renderRoute(path);
      expect(
        await screen.findByRole(
          'heading',
          { name: 'Amelia Chen' },
          routeTimeout,
        ),
      ).toBeInTheDocument();
      await waitFor(
        () =>
          expect(router.state.location.pathname).toBe('/people/amelia-chen'),
        routeTimeout,
      );
    },
  );
});
