import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider } from 'react-router-dom';
import { createTestRouter } from '@/App';

function renderJobs(path = '/jobs') {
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

afterEach(() => {
  localStorage.removeItem('rsp-demo-auth-state');
  localStorage.removeItem('rsp-demo-role');
  sessionStorage.removeItem('rsp-auth-return-to');
});

describe('Jobs', () => {
  it('lets visitors browse positions, but sends My Applications to sign-in', async () => {
    localStorage.setItem('rsp-demo-auth-state', 'signed-out');
    const router = renderJobs();
    expect(
      await screen.findByRole('heading', { name: 'Jobs' }, { timeout: 5000 }),
    ).toBeVisible();
    expect(
      await screen.findByRole('table', { name: /Job positions/ }),
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Sign In to Add a Position' }),
    ).toBeVisible();
    expect(
      screen.queryByRole('checkbox', { name: /Applied to/ }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'My Applications' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/sign-in'),
    );
    expect(router.state.location.search).toContain(
      'returnTo=%2Fjobs%2Fapplications',
    );
  });

  it('edits stages together and keeps direct history actions', async () => {
    localStorage.setItem('rsp-demo-role', 'student');
    const router = renderJobs();
    const title = 'Software Engineering Intern, Summer 2026';
    const checkbox = await screen.findByRole('checkbox', {
      name: `Applied to ${title} at Google`,
    });
    await waitFor(() => expect(checkbox).toBeEnabled());
    await userEvent.click(checkbox);
    await waitFor(() => expect(checkbox).toBeChecked());
    expect(router.state.location.pathname).toBe('/jobs');
    await userEvent.click(screen.getByRole('tab', { name: 'My Applications' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/jobs/applications'),
    );
    const showHistory = async () =>
      userEvent.click(
        await screen.findByRole('button', {
          name: /^Show history for Software Engineering Intern, Summer 2026/,
        }),
      );
    await showHistory();
    const openEditor = async () => {
      await userEvent.click(
        await screen.findByRole('button', {
          name: `Edit application for ${title} at Google`,
        }),
      );
      return screen.findByRole('dialog', { name: 'Edit Application' });
    };
    let dialog = await openEditor();
    expect(
      within(dialog).getByRole('button', { name: /choose applied date/i }),
    ).toBeVisible();
    expect(
      within(dialog).queryByLabelText('Stage Name'),
    ).not.toBeInTheDocument();
    const appliedNotes = 'Listed Sydney as my first preference.';
    const getAppliedNotes = () =>
      within(within(dialog).getByRole('group', { name: 'Applied' })).getByRole(
        'textbox',
        { name: 'Notes' },
      );
    fireEvent.change(getAppliedNotes(), { target: { value: appliedNotes } });
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Add Stage' }),
    );
    fireEvent.change(within(dialog).getByLabelText('Stage Name'), {
      target: { value: 'Phone Screen' },
    });
    fireEvent.change(
      within(within(dialog).getByRole('group', { name: 'Stage 1' })).getByRole(
        'textbox',
        { name: 'Notes' },
      ),
      { target: { value: 'Private preparation' } },
    );
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Add Stage' }),
    );
    fireEvent.change(within(dialog).getAllByLabelText('Stage Name')[1], {
      target: { value: 'Technical Interview' },
    });
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Move Stage 2 Up' }),
    );
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Save Changes' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    const stage = screen.getByRole('status', {
      name: `Current stage for ${title} at Google`,
    });
    expect(stage).toHaveTextContent('Phone Screen');
    expect(
      screen.queryByRole('columnheader', { name: 'Status' }),
    ).not.toBeInTheDocument();
    const history = screen.getByRole('region', {
      name: `Application history for ${title}`,
    });
    expect(within(history).getByText(appliedNotes)).toBeVisible();
    expect(
      within(within(history).getByRole('list', { name: 'Application stages' }))
        .getAllByRole('heading')
        .map((h) => h.textContent),
    ).toEqual(['Applied', 'Technical Interview', 'Phone Screen']);
    expect(
      within(history).getByRole('button', { name: 'Add Stage' }),
    ).toBeVisible();
    dialog = await openEditor();
    expect(getAppliedNotes()).toHaveValue(appliedNotes);
    expect(
      within(dialog)
        .getAllByLabelText('Stage Name')
        .map((input) => (input as HTMLInputElement).value),
    ).toEqual(['Technical Interview', 'Phone Screen']);
    fireEvent.change(within(dialog).getAllByLabelText('Stage Name')[0], {
      target: { value: 'Technical Interview Unsaved' },
    });
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    );
    expect(
      within(history).queryByText('Technical Interview Unsaved'),
    ).not.toBeInTheDocument();
    dialog = await openEditor();
    await userEvent.click(
      within(dialog).getByRole('combobox', { name: 'Status' }),
    );
    await userEvent.click(
      await screen.findByRole('option', { name: 'Rejected' }),
    );
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Save Changes' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(
      screen.queryByRole('status', {
        name: `Current stage for ${title} at Google`,
      }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('combobox', { name: 'Application Status Filter' }),
    );
    await userEvent.click(
      await screen.findByRole('option', { name: 'Rejected' }),
    );
    expect(
      await screen.findByRole('status', {
        name: `Current stage for ${title} at Google`,
      }),
    ).toHaveTextContent('Rejected');
    expect(
      screen.queryByRole('combobox', { name: /^Status for/ }),
    ).not.toBeInTheDocument();
    if (
      !screen.queryByRole('region', {
        name: `Application history for ${title}`,
      })
    )
      await showHistory();
    expect(
      screen.getByRole('region', { name: `Application history for ${title}` }),
    ).toHaveTextContent('Rejected');
  });

  it('lets staff cancel or confirm closing a position without typing', async () => {
    localStorage.setItem('rsp-demo-role', 'coordinator');
    renderJobs();
    const title = 'Software Engineering Intern, Summer 2026';
    const manageName = `Manage ${title} at Google`;
    await userEvent.click(
      await screen.findByRole('button', { name: manageName }),
    );
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Close Position' }),
    );
    let dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveAccessibleName(`Close position at Google (${title})?`);
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Confirm' }),
    ).toBeEnabled();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    );
    expect(screen.getByRole('button', { name: manageName })).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: manageName }));
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Close Position' }),
    );
    dialog = await screen.findByRole('alertdialog');
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Confirm' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: manageName }),
      ).not.toBeInTheDocument(),
    );
    await userEvent.click(screen.getByRole('combobox', { name: 'Listings' }));
    await userEvent.click(
      await screen.findByRole('option', { name: 'Closed Positions' }),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: manageName }),
    );
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Reopen Position' }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: manageName }),
      ).not.toBeInTheDocument(),
    );
  });

  it('adds and edits a private application without publishing it to Positions', async () => {
    localStorage.setItem('rsp-demo-role', 'student');
    renderJobs('/jobs/applications');

    await userEvent.click(
      await screen.findByRole('button', { name: 'Add Private Application' }),
    );
    const publicPrompt = await screen.findByRole('alertdialog', {
      name: 'Add a private application?',
    });
    await userEvent.click(
      within(publicPrompt).getByRole('button', {
        name: 'Post on Positions Instead',
      }),
    );
    const addPositionDialog = await screen.findByRole('dialog', {
      name: 'Add Position',
    });
    await userEvent.click(
      within(addPositionDialog).getByRole('button', { name: 'Cancel' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    await userEvent.click(screen.getByRole('tab', { name: 'My Applications' }));

    await userEvent.click(
      await screen.findByRole('button', { name: 'Add Private Application' }),
    );
    const confirmPrivate = await screen.findByRole('alertdialog', {
      name: 'Add a private application?',
    });
    await userEvent.click(
      within(confirmPrivate).getByRole('button', {
        name: 'Add Private Application',
      }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Add Private Application',
    });
    fireEvent.change(within(dialog).getByLabelText('Company'), {
      target: { value: 'Stealth AI Co' },
    });
    fireEvent.change(within(dialog).getByLabelText('Job Title'), {
      target: { value: 'Private SWE Intern' },
    });
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Add Private Application' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );

    expect(await screen.findByText('Private SWE Intern')).toBeVisible();
    expect(screen.getByText('Private')).toBeVisible();

    await userEvent.click(
      screen.getByRole('button', {
        name: 'Edit application for Private SWE Intern at Stealth AI Co',
      }),
    );
    const editDialog = await screen.findByRole('dialog', {
      name: 'Edit Application',
    });
    expect(within(editDialog).getByText('Private')).toBeVisible();
    expect(
      within(editDialog).queryByRole('checkbox', { name: 'Share Progress' }),
    ).not.toBeInTheDocument();
    fireEvent.change(within(editDialog).getByLabelText('Job Title'), {
      target: { value: 'Private ML Intern' },
    });
    await userEvent.click(
      within(editDialog).getByRole('button', { name: 'Save Changes' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(await screen.findByText('Private ML Intern')).toBeVisible();

    await userEvent.click(screen.getByRole('tab', { name: 'Positions' }));
    await screen.findByRole('table', { name: /Job positions/ });
    expect(screen.queryByText('Stealth AI Co')).not.toBeInTheDocument();
    expect(screen.queryByText('Private ML Intern')).not.toBeInTheDocument();
  });

  it('reports positions with live counts, lets staff clear reports, and preserves notes on delete', async () => {
    localStorage.setItem('rsp-demo-role', 'coordinator');
    renderJobs();
    const title = 'Software Engineer';
    const company = 'Microsoft';

    // Track the application first so deleting the position must preserve it.
    const applied = await screen.findByRole('checkbox', {
      name: `Applied to ${title} at ${company}`,
    });
    await waitFor(() => expect(applied).toBeEnabled());
    await userEvent.click(applied);
    await waitFor(() => expect(applied).toBeChecked());

    // Report as Bad Job, switch to Closed, withdraw, then re-report for staff clear.
    const reportButton = () =>
      screen.getByRole('button', {
        name: new RegExp(`^Report ${title} at ${company}`),
      });
    await userEvent.click(reportButton());
    await userEvent.click(
      await screen.findByRole('menuitem', { name: /Bad Job/ }),
    );
    await waitFor(() => expect(reportButton()).toHaveTextContent('1'));

    await userEvent.click(reportButton());
    await userEvent.click(
      await screen.findByRole('menuitem', { name: /Closed/ }),
    );
    await waitFor(() => expect(reportButton()).toHaveTextContent('1'));

    await userEvent.click(reportButton());
    await userEvent.click(
      await screen.findByRole('menuitem', { name: /Closed/ }),
    );
    await waitFor(() => expect(reportButton()).toHaveTextContent(''));

    await userEvent.click(reportButton());
    await userEvent.click(
      await screen.findByRole('menuitem', { name: /Duplicate/ }),
    );
    await waitFor(() => expect(reportButton()).toHaveTextContent('1'));

    // Staff clears reports from Manage menu with a single Confirm step.
    await userEvent.click(
      screen.getByRole('button', { name: `Manage ${title} at ${company}` }),
    );
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Clear Reports' }),
    );
    const clearConfirm = await screen.findByRole('alertdialog');
    expect(within(clearConfirm).queryByRole('textbox')).not.toBeInTheDocument();
    await userEvent.click(
      within(clearConfirm).getByRole('button', { name: 'Confirm' }),
    );
    await waitFor(() => expect(reportButton()).toHaveTextContent(''));

    // Staff deletes the position; tracked application survives privately.
    await userEvent.click(
      screen.getByRole('button', { name: `Manage ${title} at ${company}` }),
    );
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Delete Position' }),
    );
    const confirm = await screen.findByRole('alertdialog');
    await userEvent.click(
      within(confirm).getByRole('button', { name: 'Confirm' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: `Manage ${title} at ${company}` }),
      ).not.toBeInTheDocument(),
    );

    await userEvent.click(screen.getByRole('tab', { name: 'My Applications' }));
    expect(
      await screen.findByRole('status', {
        name: `Current stage for ${title} at ${company}`,
      }),
    ).toBeVisible();
    expect(screen.getAllByText('Private').length).toBeGreaterThanOrEqual(1);

    // Expanded row Remove Application also uses the single-step Confirm dialog without typing.
    await userEvent.click(
      screen.getByRole('button', {
        name: new RegExp(`^Show history for ${title}`),
      }),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Remove Application' }),
    );
    const removeConfirm = await screen.findByRole('alertdialog', {
      name: `Remove application for ${company} (${title})?`,
    });
    expect(
      within(removeConfirm).queryByRole('textbox'),
    ).not.toBeInTheDocument();
    await userEvent.click(
      within(removeConfirm).getByRole('button', { name: 'Confirm' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('status', {
          name: `Current stage for ${title} at ${company}`,
        }),
      ).not.toBeInTheDocument(),
    );
  });

  it('shows read-only report counts and a sign-in link in a popover when signed out', async () => {
    localStorage.setItem('rsp-demo-role', 'student');
    renderJobs();
    const title = 'Software Engineering Intern, Summer 2026';
    const company = 'Google';

    const reportButton = await screen.findByRole('button', {
      name: new RegExp(`^Report ${title} at ${company}`),
    });
    await userEvent.click(reportButton);
    await userEvent.click(
      await screen.findByRole('menuitem', { name: /Bad Job/ }),
    );
    await waitFor(() => expect(reportButton).toHaveTextContent('1'));
    cleanup();

    localStorage.setItem('rsp-demo-auth-state', 'signed-out');
    renderJobs();
    const publicTrigger = await screen.findByRole('button', {
      name: `1 report for ${title} at ${company}`,
    });
    await userEvent.click(publicTrigger);
    expect(await screen.findByText('Open Reports')).toBeVisible();
    const signInLink = screen.getByRole('link', { name: 'Sign In to Report' });
    expect(signInLink).toHaveAttribute('href', '/sign-in?returnTo=%2Fjobs');
  });
});
