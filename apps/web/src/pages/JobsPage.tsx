import { JobApplicationForm } from '@/components/JobApplicationForm';
import { JobProgressChart } from '@/components/JobProgressChart';
import {
  compareJobStageDates,
  currentJobStage,
  isMergedAppliedNote,
} from '@/jobStages';
import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef, Row, SortingState } from '@tanstack/react-table';
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import {
  IconArchive,
  IconArchiveOff,
  IconBuilding,
  IconCheck,
  IconDotsVertical,
  IconEdit,
  IconFlag,
  IconFlagFilled,
  IconFlagOff,
  IconGitMerge,
  IconPlus,
  IconTrash,
} from '@tabler/icons-react';
import {
  jobRequest,
  useJobActions,
  useJobApplications,
  useJobPositions,
  useJobReferralCounts,
  useMyJobReports,
} from '@/api/jobs';
import type {
  JobApplication,
  JobCategory,
  JobStage,
  JobCompany,
  JobPosition,
  JobPositionReportReason,
} from '@/api/generated/models';
import { Page, PageHeader, usePageTitle } from '@/components/Common';
import { DataTable, ExpandRowButton } from '@/components/DataTable';
import { ExternalLink } from '@/components/ExternalLink';
import { NamedConfirmation } from '@/components/Dialogs';
import { InfoTip } from '@/components/InfoTip';
import {
  CompanyForm,
  CustomApplicationForm,
  JobSelect,
  MergePositionForm,
  PositionForm,
  StageForm,
} from '@/components/JobForms';
import { useJobsUser } from '@/components/JobsShell';
import { ReferralGuidelines, Referrals } from '@/components/Referrals';
import { StatusBadge } from '@/components/StatusBadge';
import { BetaBadge } from '@/components/BetaBadge';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { formatCalendarDay } from '@/utils';
import {
  applicationRole,
  canAccessJobReferrals,
  canManageJobs,
  canRequestJobReferral,
  jobApplicationStatuses,
  jobCategories,
  jobCategoryControlClasses,
  jobReportReasons,
  jobTypes,
  localJobDate,
  positionInput,
  reportCountForReason,
  totalReportCount,
  type ApplicationRole,
} from '@/jobs';

export function JobsPage() {
  usePageTitle('Jobs');
  const user = useJobsUser();
  const referralsEnabled = canAccessJobReferrals(user);
  const requestEnabled = Boolean(
    user && referralsEnabled && canRequestJobReferral(user),
  );
  const location = useLocation();
  const navigate = useNavigate();
  const [addPositionOpen, setAddPositionOpen] = useState(false);
  const active = location.pathname.split('/')[2] || 'positions';
  const pageTabs = (
    <TabsList
      aria-label="Jobs"
      className={cn(
        'group-data-[orientation=horizontal]/tabs:h-9',
        referralsEnabled &&
          'max-[30rem]:w-full max-[30rem]:flex-wrap max-[30rem]:group-data-[orientation=horizontal]/tabs:h-auto max-[30rem]:[&>[role=tab]]:h-8',
        requestEnabled && 'max-[30rem]:grid max-[30rem]:grid-cols-2',
      )}
    >
      <TabsTrigger value="positions">Positions</TabsTrigger>
      <TabsTrigger value="applications">My Applications</TabsTrigger>
      {requestEnabled && (
        <TabsTrigger value="referrals">Request Referrals</TabsTrigger>
      )}
      {referralsEnabled && (
        <TabsTrigger value="refer-candidates">Refer Candidates</TabsTrigger>
      )}
    </TabsList>
  );
  const renderPage = (
    guidelinesLink: ReactNode,
    guidelinesNotice: ReactNode,
  ) => {
    const referralTab = active === 'referrals' || active === 'refer-candidates';
    const layout = (actions: ReactNode, referralContent?: ReactNode) => (
      <>
        <PageHeader
          title="Jobs"
          status={
            <>
              <BetaBadge />
              <JobsHelp />
              {guidelinesLink}
            </>
          }
          actions={actions}
        />
        <Tabs
          value={active}
          onValueChange={(value) =>
            navigate(value === 'positions' ? '/jobs' : `/jobs/${value}`)
          }
        >
          <TabsContent value="positions">
            {active === 'positions' && <Positions toolbarLead={pageTabs} />}
          </TabsContent>
          <TabsContent value="applications">
            {active === 'applications' && (
              <Applications toolbarLead={pageTabs} />
            )}
          </TabsContent>
          {(['referrals', 'refer-candidates'] as const).map((tab) => (
            <TabsContent key={tab} value={tab} className="space-y-6">
              {active === tab && (
                <>
                  {guidelinesNotice}
                  {referralContent}
                </>
              )}
            </TabsContent>
          ))}
        </Tabs>
      </>
    );
    return (
      <Page>
        {referralTab &&
        user &&
        (active === 'referrals' ? requestEnabled : referralsEnabled) ? (
          <Referrals
            toolbarLead={pageTabs}
            userId={user.id}
            refer={active === 'refer-candidates'}
            canRefer={user.alumni}
            layout={layout}
          />
        ) : (
          layout(
            active === 'positions' ? (
              <AddPosition
                open={addPositionOpen}
                onOpenChange={setAddPositionOpen}
              />
            ) : active === 'applications' ? (
              <AddCustomApplication
                onPostPublicly={() => {
                  navigate('/jobs');
                  setAddPositionOpen(true);
                }}
              />
            ) : undefined,
          )
        )}
      </Page>
    );
  };
  return (
    <ReferralGuidelines
      key={user?.id}
      userId={user?.id}
      page={
        active === 'referrals' || active === 'refer-candidates'
          ? active
          : undefined
      }
    >
      {renderPage}
    </ReferralGuidelines>
  );
}

function JobsHelp() {
  return (
    <InfoTip
      label="What each Jobs tab does"
      size={18}
      contentClassName="max-h-(--available-height) w-96 max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain p-4"
    >
      <PopoverTitle className="sr-only">What each Jobs tab does</PopoverTitle>
      <dl className="grid gap-2.5">
        <div>
          <dt className="font-semibold text-foreground">Positions</dt>
          <dd>
            Start here to find roles. Apply on the employer’s site, then tick{' '}
            <strong>Applied</strong> in RSP to add the role to My Applications.
            Use the flag button to report a bad job, duplicate, or closed
            listing.
          </dd>
        </div>
        <div>
          <dt className="font-semibold text-foreground">My Applications</dt>
          <dd>
            Track applications from Positions or add private applications only
            you can see. Open an application to update its status or log
            interview stages, dates, and private notes. For shared positions,
            Share Progress adds your stages to the position’s shared counts.
            Your name, dates, and notes stay private.
          </dd>
        </div>
        <div>
          <dt className="font-semibold text-foreground">Request Referrals</dt>
          <dd>
            Create a profile with a public resume link and a short note about
            why you’d be a good referral. Use that profile to request up to five
            open roles at a time. A referrer may reach out on Discord.
          </dd>
        </div>
        <div>
          <dt className="font-semibold text-foreground">Refer Candidates</dt>
          <dd>
            If you’ve graduated from RSP, choose Open to Referring and pick a
            company you work for. You’ll see who’s requested a referral there,
            which roles they want, and their resume links. Reach out on Discord
            if you can help.
          </dd>
        </div>
      </dl>
    </InfoTip>
  );
}

function AddPosition({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const user = useJobsUser();
  if (!user)
    return (
      <Link
        className={buttonVariants({ variant: 'outline' })}
        to="/sign-in?returnTo=%2Fjobs"
      >
        Sign In to Add a Position
      </Link>
    );
  return (
    <>
      <Button onClick={() => onOpenChange(true)}>
        <IconPlus size={18} aria-hidden="true" />
        Add Position
      </Button>
      {open && <PositionForm onClose={() => onOpenChange(false)} />}
    </>
  );
}

function AddCustomApplication({
  onPostPublicly,
}: {
  onPostPublicly: () => void;
}) {
  const user = useJobsUser();
  const [step, setStep] = useState<'closed' | 'confirm' | 'form'>('closed');
  if (!user) return null;
  return (
    <>
      <Button onClick={() => setStep('confirm')}>
        <IconPlus size={18} aria-hidden="true" />
        Add Private Application
      </Button>
      <AlertDialog
        open={step === 'confirm'}
        onOpenChange={(open) => {
          if (!open) setStep('closed');
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Add a private application?</AlertDialogTitle>
          <AlertDialogDescription>
            Private applications are only visible to you and will not appear on
            Positions or share progress. If other RSP members could benefit from
            this position, post it on Positions instead.
          </AlertDialogDescription>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="secondary"
              type="button"
              onClick={() => {
                setStep('closed');
                onPostPublicly();
              }}
            >
              Post on Positions Instead
            </Button>
            <Button type="button" onClick={() => setStep('form')}>
              Add Private Application
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
      {step === 'form' && (
        <CustomApplicationForm onClose={() => setStep('closed')} />
      )}
    </>
  );
}

function CompanyLink({ position }: { position: JobPosition }) {
  return (
    <ExternalLink
      href={position.applicationUrl}
      aria-label={`Apply for ${position.title} at ${position.company.name}`}
      title={`Apply at ${position.company.name} (opens in a new tab)`}
      className="min-h-8 min-w-0 rounded-sm font-medium text-foreground"
    >
      <span className="truncate">{position.company.name}</span>
    </ExternalLink>
  );
}

function ApplicationCompanyLink({ role }: { role: ApplicationRole }) {
  if (!role.applicationUrl) {
    return (
      <span className="inline-flex min-h-8 max-w-full min-w-0 items-center font-medium text-foreground">
        <span className="truncate">{role.companyName}</span>
      </span>
    );
  }
  return (
    <ExternalLink
      href={role.applicationUrl}
      aria-label={`Apply for ${role.title} at ${role.companyName}`}
      title={`Apply at ${role.companyName} (opens in a new tab)`}
      className="min-h-8 min-w-0 rounded-sm font-medium text-foreground"
    >
      <span className="truncate">{role.companyName}</span>
    </ExternalLink>
  );
}

/** Where a company category (its Details colour) sorts. */
function categoryRank(category: JobCategory) {
  return jobCategories.findIndex((entry) => entry.value === category);
}

function JobDetailsButton<T>({
  row,
  title,
  category,
  history = false,
}: {
  row: Row<T>;
  title: string;
  category: JobCategory;
  history?: boolean;
}) {
  const categoryLabel = jobCategories.find((c) => c.value === category)?.label;
  return (
    <ExpandRowButton
      row={row}
      subject={`${history ? 'history' : 'details'} for ${title} · ${categoryLabel}`}
      title={categoryLabel}
      className={`rounded-sm hover:text-job-category-foreground aria-expanded:text-job-category-foreground ${jobCategoryControlClasses[category]}`}
    />
  );
}

function JobText({ text }: { text: string }) {
  return (
    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
      {text.split(/(https:\/\/[^\s]+)/g).map((part, i) =>
        part.startsWith('https://') ? (
          <ExternalLink key={i} href={part}>
            <span className="min-w-0 break-all">{part}</span>
          </ExternalLink>
        ) : (
          part
        ),
      )}
    </p>
  );
}

function PositionOverview({
  position,
  showTitle = true,
}: {
  position: JobPosition;
  showTitle?: boolean;
}) {
  const type = jobTypes.find(
    (entry) => entry.value === position.jobType,
  )?.label;
  const category = jobCategories.find(
    (entry) => entry.value === position.company.category,
  )?.label;
  return (
    <div className="grid min-w-0 gap-2">
      {showTitle && (
        <h3 className="text-base font-semibold [overflow-wrap:anywhere]">
          {position.title}
        </h3>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        {showTitle && (
          <span className="font-medium text-foreground [overflow-wrap:anywhere]">
            {position.company.name}
          </span>
        )}
        <span className="[overflow-wrap:anywhere]">
          {[type, category, ...position.locations].filter(Boolean).join(' · ')}
        </span>
        <span className="whitespace-nowrap">
          Added{' '}
          <time dateTime={position.createdAt}>
            {formatCalendarDay(new Date(position.createdAt))}
          </time>
        </span>
        {position.status === 'closed' && (
          <StatusBadge>Position Closed</StatusBadge>
        )}
      </div>
      {position.eligibility && (
        <div className="grid gap-1">
          <h4 className="text-sm font-semibold">Eligibility Requirements</h4>
          <JobText text={position.eligibility} />
        </div>
      )}
    </div>
  );
}

function ApplicationOverview({
  role,
  showTitle = true,
}: {
  role: ApplicationRole;
  showTitle?: boolean;
}) {
  const type = jobTypes.find((entry) => entry.value === role.jobType)?.label;
  const category = jobCategories.find(
    (entry) => entry.value === role.category,
  )?.label;
  return (
    <div className="grid min-w-0 gap-2">
      {showTitle && (
        <h3 className="text-base font-semibold [overflow-wrap:anywhere]">
          {role.title}
        </h3>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        {showTitle && (
          <span className="font-medium text-foreground [overflow-wrap:anywhere]">
            {role.companyName}
          </span>
        )}
        <span className="[overflow-wrap:anywhere]">
          {[type, category, ...role.locations].filter(Boolean).join(' · ')}
        </span>
        {role.createdAt && (
          <span className="whitespace-nowrap">
            Added{' '}
            <time dateTime={role.createdAt}>
              {formatCalendarDay(new Date(role.createdAt))}
            </time>
          </span>
        )}
        {role.status === 'closed' && <StatusBadge>Position Closed</StatusBadge>}
      </div>
      {role.eligibility && (
        <div className="grid gap-1">
          <h4 className="text-sm font-semibold">Eligibility Requirements</h4>
          <JobText text={role.eligibility} />
        </div>
      )}
    </div>
  );
}

function PositionNotes({ notes }: { notes: string }) {
  if (!notes) return null;
  return (
    <div className="grid gap-1">
      <h4 className="text-sm font-semibold">Position Notes</h4>
      <JobText text={notes} />
    </div>
  );
}

function PositionDetails({
  position,
  showOverview = true,
}: {
  position: JobPosition;
  showOverview?: boolean;
}) {
  return (
    <div className="grid min-w-0 max-w-[calc(100cqw-2rem)] gap-4 min-[56rem]:sticky min-[56rem]:left-4">
      {showOverview && <PositionOverview position={position} />}
      <PositionNotes notes={position.notes} />
      <JobProgressChart positionId={position.id} />
    </div>
  );
}

function PositionAddedDate({
  position,
  showLabel = false,
}: {
  position: JobPosition;
  showLabel?: boolean;
}) {
  const addedAt = new Date(position.createdAt);
  const age = Date.now() - addedAt.getTime();
  const isNew =
    position.status === 'open' && age >= 0 && age < 48 * 60 * 60 * 1000;

  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="whitespace-nowrap">
        {showLabel && 'Added '}
        <time dateTime={position.createdAt}>{formatCalendarDay(addedAt)}</time>
      </span>
      {isNew && <StatusBadge tone="info">New</StatusBadge>}
    </span>
  );
}

function Positions({ toolbarLead }: { toolbarLead: ReactNode }) {
  const user = useJobsUser();
  const positions = useJobPositions();
  const applications = useJobApplications(user?.id);
  const myReports = useMyJobReports(user?.id);
  const referralCounts = useJobReferralCounts(
    canAccessJobReferrals(user) ? user?.id : undefined,
  );
  const save = useJobActions(user?.id);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const focus = params.get('position');
  const focused = useQuery({
    queryKey: ['jobs', 'position', focus],
    queryFn: () =>
      jobRequest<JobPosition>(`/jobs/positions/${encodeURIComponent(focus!)}`),
    enabled: Boolean(focus),
  });
  const focusID = focused.data?.id ?? focus;
  const [status, setStatus] = useState('open');
  const [applicationFilter, setApplicationFilter] = useState(() => {
    const saved =
      user && localStorage.getItem(`rsp-jobs-applied-filter:${user.id}`);
    return saved === 'applied' || saved === 'not-applied' ? saved : 'all';
  });
  const [sorting, setSorting] = useState<SortingState>([
    { id: 'added', desc: true },
  ]);
  const [error, setError] = useState('');
  const [pendingPositions, setPendingPositions] = useState<Set<string>>(
    () => new Set(),
  );
  const [edit, setEdit] = useState<JobPosition>();
  const [company, setCompany] = useState<JobCompany>();
  const [merge, setMerge] = useState<JobPosition>();
  const [clearReportsTarget, setClearReportsTarget] = useState<JobPosition>();
  const [closePosition, setClosePosition] = useState<JobPosition>();
  const [deletePosition, setDeletePosition] = useState<JobPosition>();
  const [remove, setRemove] = useState<JobApplication>();
  const all = positions.data ?? [];
  const appliedIDs = new Set(
    applications.data?.flatMap((a) => (a.position ? [a.position.id] : [])),
  );
  const myReportByPosition = new Map(
    myReports.data?.map((r) => [r.positionId, r.reason]),
  );
  const referrerCounts = new Map(
    referralCounts.data?.map(({ companyId, count }) => [companyId, count]),
  );
  const shown = all.filter(
    (p) => status === 'all' || p.status === status || p.id === focusID,
  );
  const ordered = [...shown].sort(
    (a, b) => Number(b.id === focusID) - Number(a.id === focusID),
  );
  const appFor = (p: JobPosition) =>
    applications.data?.find((a) => a.position?.id === p.id);
  function setPositionPending(id: string, pending: boolean) {
    setPendingPositions((previous) => {
      const next = new Set(previous);
      if (pending) next.add(id);
      else next.delete(id);
      return next;
    });
  }
  function companyCell(position: JobPosition) {
    const count =
      position.status === 'open'
        ? (referrerCounts.get(position.company.id) ?? 0)
        : 0;
    return (
      <div className="grid min-w-0 gap-1">
        <CompanyLink position={position} />
        {count > 0 &&
          (user && canRequestJobReferral(user) ? (
            <Link
              to={`/jobs/referrals?company=${encodeURIComponent(position.company.id)}`}
              aria-label={`${count} ${count === 1 ? 'referrer' : 'referrers'} at ${position.company.name}. Browse referral positions.`}
              className="w-fit rounded-sm text-xs text-muted-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {count} {count === 1 ? 'referrer' : 'referrers'}
            </Link>
          ) : (
            <span className="text-xs text-muted-foreground">
              {count} {count === 1 ? 'referrer' : 'referrers'}
            </span>
          ))}
      </div>
    );
  }
  async function applied(p: JobPosition, checked: boolean) {
    if (!user) return;
    const existing = appFor(p);
    if (!checked) {
      setRemove(existing);
      return;
    }
    if (existing) return;
    setError('');
    setPositionPending(p.id, true);
    try {
      await save('/me/job-applications', 'POST', {
        positionId: p.id,
        date: localJobDate(),
      });
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Unable to track this application.',
      );
    } finally {
      setPositionPending(p.id, false);
    }
  }
  function appliedControl(p: JobPosition) {
    return user ? (
      <div className="flex items-center gap-2">
        <Checkbox
          aria-label={`Applied to ${p.title} at ${p.company.name}`}
          checked={Boolean(appFor(p))}
          disabled={
            pendingPositions.has(p.id) ||
            applications.isLoading ||
            applications.isError
          }
          onCheckedChange={(checked) => void applied(p, checked === true)}
        />
        <span className="min-[56rem]:sr-only">Applied</span>
      </div>
    ) : null;
  }
  function staffAction(action: () => void) {
    if (!user?.mfaVerified) {
      sessionStorage.setItem('rsp-auth-return-to', '/jobs');
      navigate('/two-factor');
      return;
    }
    action();
  }
  async function toggleStatus(p: JobPosition) {
    setPositionPending(p.id, true);
    setError('');
    try {
      await save(`/jobs/positions/${p.id}`, 'PATCH', {
        ...positionInput(p),
        status: p.status === 'open' ? 'closed' : 'open',
      });
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Unable to update the position.',
      );
    } finally {
      setPositionPending(p.id, false);
    }
  }
  async function toggleReport(p: JobPosition, reason: JobPositionReportReason) {
    if (!user) return;
    setError('');
    setPositionPending(p.id, true);
    try {
      if (myReportByPosition.get(p.id) === reason) {
        await save(`/jobs/positions/${p.id}/report`, 'DELETE');
      } else {
        await save(`/jobs/positions/${p.id}/report`, 'PUT', { reason });
      }
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Unable to update your report.',
      );
    } finally {
      setPositionPending(p.id, false);
    }
  }
  function reportControl(p: JobPosition, hideWhenEmpty = false) {
    const total = totalReportCount(p.reportCounts);
    const mine = myReportByPosition.get(p.id);
    if (!user && total === 0) {
      return hideWhenEmpty ? null : (
        <span className="text-muted-foreground">—</span>
      );
    }
    const FlagIcon = mine ? IconFlagFilled : IconFlag;
    const countLabel = `${total} ${total === 1 ? 'report' : 'reports'}`;
    const triggerButton = (
      <Button
        variant="ghost"
        size="sm"
        disabled={pendingPositions.has(p.id)}
        title={
          user
            ? mine
              ? 'Update or withdraw your report'
              : 'Report position'
            : countLabel
        }
        aria-label={
          user
            ? `Report ${p.title} at ${p.company.name}${total > 0 ? `, ${countLabel}` : ''}`
            : `${countLabel} for ${p.title} at ${p.company.name}`
        }
        className={cn(
          'h-8 gap-1 px-2',
          !hideWhenEmpty && '-ml-2',
          total > 0
            ? 'bg-warning-soft text-warning hover:bg-warning-soft/80 hover:text-warning aria-expanded:bg-warning-soft/80 aria-expanded:text-warning'
            : 'text-muted-foreground',
        )}
      />
    );
    const triggerContent = (
      <>
        <FlagIcon size={16} aria-hidden="true" />
        {total > 0 && (
          <span className="text-xs font-medium tabular-nums">{total}</span>
        )}
      </>
    );
    if (!user) {
      return (
        <Popover>
          <PopoverTrigger render={triggerButton}>
            {triggerContent}
          </PopoverTrigger>
          <PopoverContent align="end" className="w-52 gap-3 p-3">
            <PopoverTitle className="text-sm font-semibold">
              Open Reports
            </PopoverTitle>
            <dl className="grid gap-1.5 text-sm">
              {jobReportReasons.map((reason) => {
                const count = reportCountForReason(
                  p.reportCounts,
                  reason.value,
                );
                return (
                  <div
                    key={reason.value}
                    className="flex items-center justify-between gap-3"
                  >
                    <dt className="text-foreground">{reason.label}</dt>
                    <dd className="text-muted-foreground tabular-nums">
                      {count}
                    </dd>
                  </div>
                );
              })}
            </dl>
            <Link
              to="/sign-in?returnTo=%2Fjobs"
              className={buttonVariants({
                variant: 'outline',
                size: 'sm',
                className: 'w-full',
              })}
            >
              Sign In to Report
            </Link>
          </PopoverContent>
        </Popover>
      );
    }
    return (
      <DropdownMenu>
        <DropdownMenuTrigger render={triggerButton}>
          {triggerContent}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-44">
          {jobReportReasons.map((reason) => {
            const count = reportCountForReason(p.reportCounts, reason.value);
            const selected = mine === reason.value;
            const disabled = reason.value === 'closed' && p.status === 'closed';
            return (
              <DropdownMenuItem
                key={reason.value}
                disabled={disabled}
                onClick={() => void toggleReport(p, reason.value)}
                className="justify-between gap-3"
              >
                <span className="flex items-center gap-2">
                  <span className="inline-flex size-4 items-center justify-center">
                    {selected && <IconCheck size={15} aria-hidden="true" />}
                  </span>
                  <span>{reason.label}</span>
                </span>
                {count > 0 && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {count}
                  </span>
                )}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }
  function staffMenu(p: JobPosition) {
    const reported = totalReportCount(p.reportCounts) > 0;
    return canManageJobs(user) ? (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              disabled={pendingPositions.has(p.id)}
              aria-label={`Manage ${p.title} at ${p.company.name}`}
            />
          }
        >
          <IconDotsVertical size={18} aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onClick={() => staffAction(() => setEdit(p))}>
            <IconEdit size={17} aria-hidden="true" /> Edit Position
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => staffAction(() => setCompany(p.company))}
          >
            <IconBuilding size={17} aria-hidden="true" /> Edit Company
          </DropdownMenuItem>
          {reported && (
            <DropdownMenuItem
              onClick={() => staffAction(() => setClearReportsTarget(p))}
            >
              <IconFlagOff size={17} aria-hidden="true" /> Clear Reports
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            variant={p.status === 'open' ? 'destructive' : 'default'}
            onClick={() =>
              staffAction(() => {
                if (p.status === 'open') setClosePosition(p);
                else void toggleStatus(p);
              })
            }
          >
            {p.status === 'open' ? (
              <IconArchive size={17} aria-hidden="true" />
            ) : (
              <IconArchiveOff size={17} aria-hidden="true" />
            )}
            {p.status === 'open' ? 'Close Position' : 'Reopen Position'}
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => staffAction(() => setMerge(p))}
          >
            <IconGitMerge size={17} aria-hidden="true" /> Merge Duplicate
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => staffAction(() => setDeletePosition(p))}
          >
            <IconTrash size={17} aria-hidden="true" /> Delete Position
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ) : null;
  }
  const columns: ColumnDef<JobPosition>[] = [
    {
      id: 'details',
      accessorFn: (p) => categoryRank(p.company.category),
      // In the category filter's order: FAAMG first.
      sortDescFirst: false,
      header: 'Details',
      cell: ({ row }) => (
        <JobDetailsButton
          row={row}
          title={row.original.title}
          category={row.original.company.category}
        />
      ),
      enableColumnFilter: false,
      meta: { width: 4.5 },
    },
    {
      id: 'company',
      accessorFn: (p) => p.company.name,
      header: 'Company',
      cell: ({ row }) => companyCell(row.original),
      meta: { width: 10.5, wrap: true },
    },
    {
      accessorKey: 'title',
      header: 'Job Title',
      cell: ({ row }) => (
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate" title={row.original.title}>
            {row.original.title}
          </span>
          {row.original.status === 'closed' && (
            <StatusBadge className="shrink-0">Closed</StatusBadge>
          )}
        </div>
      ),
    },
    {
      accessorKey: 'jobType',
      header: 'Job Type',
      cell: ({ row }) =>
        jobTypes.find((t) => t.value === row.original.jobType)?.label,
      meta: { width: 6, filterOptions: jobTypes },
    },
    {
      accessorKey: 'eligibility',
      header: 'Eligibility Requirements',
      cell: ({ row }) => (
        <span title={row.original.eligibility}>
          {row.original.eligibility || '—'}
        </span>
      ),
      meta: { width: 9 },
    },
    {
      id: 'location',
      accessorFn: (p) => p.locations.join(' · '),
      header: 'Locations',
      meta: { width: 9 },
    },
    {
      id: 'added',
      accessorFn: (p) => new Date(p.createdAt).getTime(),
      sortingFn: (a, b) => {
        // Direct position links stay first under either date ordering.
        const focusedOrder =
          Number(a.original.id === focusID) - Number(b.original.id === focusID);
        if (focusedOrder)
          return (
            focusedOrder *
            (sorting.find((s) => s.id === 'added')?.desc ? 1 : -1)
          );
        return a.getValue<number>('added') - b.getValue<number>('added');
      },
      header: 'Added',
      cell: ({ row }) => <PositionAddedDate position={row.original} />,
      enableColumnFilter: false,
      meta: { width: 6.5 },
    },
    ...(user
      ? [
          {
            id: 'applied',
            accessorFn: (p) => (appFor(p) ? 1 : 0),
            header: 'Applied',
            cell: ({ row }) => appliedControl(row.original),
            enableColumnFilter: false,
            sortDescFirst: true,
            meta: { width: 5 },
          } as ColumnDef<JobPosition>,
        ]
      : []),
    {
      id: 'reports',
      accessorFn: (p) => totalReportCount(p.reportCounts),
      header: 'Reports',
      cell: ({ row }) => reportControl(row.original),
      enableColumnFilter: false,
      sortDescFirst: true,
      meta: { width: 6.25 },
    },
    ...(canManageJobs(user)
      ? [
          {
            id: 'actions',
            header: '',
            cell: ({ row }) => staffMenu(row.original),
            enableColumnFilter: false,
            enableSorting: false,
            meta: { width: 4.5, align: 'end' },
          } as ColumnDef<JobPosition>,
        ]
      : []),
  ];
  const [category, setCategory] = useState('all');
  const filtered = ordered.filter(
    (p) =>
      p.id === focusID ||
      ((category === 'all' || p.company.category === category) &&
        (!user ||
          applicationFilter === 'all' ||
          (applications.isSuccess &&
            appliedIDs.has(p.id) === (applicationFilter === 'applied')))),
  );
  const sortOrder =
    sorting[0]?.id === 'added'
      ? sorting[0].desc
        ? 'newest'
        : 'oldest'
      : 'custom';
  return (
    <>
      {error && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {error}
        </p>
      )}
      {applications.isError && applicationFilter === 'all' && (
        <p role="alert" className="mb-4 text-sm">
          Could not load your Applied markers.{' '}
          <Button variant="link" onClick={() => void applications.refetch()}>
            Try Again
          </Button>
        </p>
      )}
      {focused.isError && (
        <p role="alert" className="mb-4 text-sm">
          That position could not be loaded. You can still browse the board.
        </p>
      )}
      <DataTable
        key={focusID ?? 'positions'}
        toolbarLead={toolbarLead}
        ariaLabel="Job positions"
        data={filtered}
        columns={columns}
        sorting={sorting}
        onSortingChange={setSorting}
        getRowId={(p) => p.id}
        defaultExpanded={focusID ? { [focusID]: true } : false}
        loading={
          positions.isLoading ||
          (Boolean(user) &&
            applicationFilter !== 'all' &&
            applications.isPending)
        }
        error={
          positions.isError ||
          (Boolean(user) && applicationFilter !== 'all' && applications.isError)
        }
        onRetry={() => {
          void positions.refetch();
          if (user) void applications.refetch();
        }}
        emptyTitle={
          applicationFilter === 'all' ? 'No Positions' : 'No Matching Positions'
        }
        emptyMessage={
          applicationFilter === 'all'
            ? 'New positions will appear here when they are shared.'
            : 'Try All to see positions regardless of whether you have applied.'
        }
        searchPlaceholder="Search positions…"
        toolbarStart={
          <>
            <JobSelect
              label="Listings"
              compact
              value={status}
              options={[
                { value: 'open', label: 'Open Positions' },
                { value: 'all', label: 'All Positions' },
                { value: 'closed', label: 'Closed Positions' },
              ]}
              onChange={setStatus}
            />
            {user && (
              <JobSelect
                label="Application Filter"
                compact
                value={applicationFilter}
                disabled={applications.isPending || applications.isError}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'not-applied', label: 'Not Applied' },
                  { value: 'applied', label: 'Applied' },
                ]}
                onChange={(value) => {
                  setApplicationFilter(value);
                  localStorage.setItem(
                    `rsp-jobs-applied-filter:${user.id}`,
                    value,
                  );
                }}
              />
            )}
            <JobSelect
              label="Sort Positions"
              compact
              value={sortOrder}
              options={[
                { value: 'newest', label: 'Newest' },
                { value: 'oldest', label: 'Oldest' },
                ...(sortOrder === 'custom'
                  ? [{ value: 'custom', label: 'Custom Sort' }]
                  : []),
              ]}
              onChange={(value) => {
                if (value !== 'custom')
                  setSorting([{ id: 'added', desc: value === 'newest' }]);
              }}
            />
          </>
        }
        extraFilters={{
          content: (
            <JobSelect
              label="Company Category"
              value={category}
              options={[
                { value: 'all', label: 'All Categories' },
                ...jobCategories,
              ]}
              onChange={setCategory}
            />
          ),
          activeCount: category === 'all' ? 0 : 1,
          onClear: () => setCategory('all'),
        }}
        renderExpanded={({ original }) => (
          <PositionDetails position={original} />
        )}
        renderCard={(row) => (
          <div className="grid gap-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <JobDetailsButton
                  row={row}
                  title={row.original.title}
                  category={row.original.company.category}
                />
                {companyCell(row.original)}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {reportControl(row.original, true)}
                {staffMenu(row.original)}
              </div>
            </div>
            <h3 className="font-semibold">{row.original.title}</h3>
            <p className="text-sm text-muted-foreground">
              {jobTypes.find((t) => t.value === row.original.jobType)?.label} ·{' '}
              {row.original.locations.join(' · ')}
              {row.original.status === 'closed' ? ' · Closed' : ''}
            </p>
            <p className="text-sm text-muted-foreground">
              <PositionAddedDate position={row.original} showLabel />
            </p>
            {row.original.eligibility && (
              <div className="grid gap-1 text-sm">
                <span className="text-muted-foreground">
                  Eligibility Requirements
                </span>
                <JobText text={row.original.eligibility} />
              </div>
            )}
            {user && appliedControl(row.original)}
            {row.getIsExpanded() && (
              <PositionDetails position={row.original} showOverview={false} />
            )}
          </div>
        )}
      />
      {edit && (
        <PositionForm position={edit} onClose={() => setEdit(undefined)} />
      )}
      {company && (
        <CompanyForm company={company} onClose={() => setCompany(undefined)} />
      )}
      {clearReportsTarget &&
        (() => {
          const total = totalReportCount(clearReportsTarget.reportCounts);
          return (
            <NamedConfirmation
              open
              name={clearReportsTarget.title}
              title={`Clear reports for ${clearReportsTarget.company.name} (${clearReportsTarget.title})?`}
              actionLabel="Clear Reports"
              confirmLabel="Confirm"
              requireTyping={false}
              description={`This clears all ${total} open ${total === 1 ? 'report' : 'reports'} for this position.`}
              onOpenChange={(open) => {
                if (!open) setClearReportsTarget(undefined);
              }}
              onConfirm={() =>
                save(
                  `/jobs/positions/${clearReportsTarget.id}/reports/clear`,
                  'POST',
                ).then(() => undefined)
              }
            />
          );
        })()}
      {closePosition && (
        <NamedConfirmation
          open
          name={closePosition.title}
          title={`Close position at ${closePosition.company.name} (${closePosition.title})?`}
          actionLabel="Close Position"
          confirmLabel="Confirm"
          requireTyping={false}
          description={`This closes the position at ${closePosition.company.name} and removes it from Open Positions. Existing applications and private notes are kept. You can reopen it later.`}
          onOpenChange={(open) => {
            if (!open) setClosePosition(undefined);
          }}
          onConfirm={() =>
            save(`/jobs/positions/${closePosition.id}`, 'PATCH', {
              ...positionInput(closePosition),
              status: 'closed',
            }).then(() => undefined)
          }
        />
      )}
      {deletePosition && (
        <NamedConfirmation
          open
          name={deletePosition.title}
          title={`Delete position at ${deletePosition.company.name} (${deletePosition.title})?`}
          actionLabel="Delete Position"
          confirmLabel="Confirm"
          requireTyping={false}
          description={`This permanently removes the position at ${deletePosition.company.name} from Positions and withdraws open referral requests for it. Any members who tracked it will keep their application history as a private application.`}
          onOpenChange={(open) => {
            if (!open) setDeletePosition(undefined);
          }}
          onConfirm={() =>
            save(`/jobs/positions/${deletePosition.id}`, 'DELETE').then(
              () => undefined,
            )
          }
        />
      )}
      {merge && (
        <MergePositionForm
          source={merge}
          positions={all}
          onClose={() => setMerge(undefined)}
        />
      )}
      {remove &&
        (() => {
          const removeRole = applicationRole(remove);
          return (
            <NamedConfirmation
              open
              name={removeRole.title}
              title={`Remove application for ${removeRole.companyName} (${removeRole.title})?`}
              actionLabel="Remove Application"
              confirmLabel="Confirm"
              requireTyping={false}
              description="This removes your application and all its private stage notes."
              onOpenChange={(open) => {
                if (!open) setRemove(undefined);
              }}
              onConfirm={() =>
                save(`/me/job-applications/${remove.id}`, 'DELETE').then(
                  () => undefined,
                )
              }
            />
          );
        })()}
    </>
  );
}

function Applications({ toolbarLead }: { toolbarLead: ReactNode }) {
  const user = useJobsUser();
  const applications = useJobApplications(user?.id);
  const [status, setStatus] = useState('active');
  const [editingId, setEditingId] = useState<string>();
  const editing = applications.data?.find((a) => a.id === editingId);
  const [params] = useSearchParams();
  const focus = params.get('application');
  const ordered = (applications.data ?? [])
    .filter((a) => status === 'all' || a.status === status)
    .sort((a, b) => Number(b.id === focus) - Number(a.id === focus));
  function editButton(application: JobApplication) {
    const role = applicationRole(application);
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        title="Edit"
        aria-label={`Edit application for ${role.title} at ${role.companyName}`}
        onClick={() => setEditingId(application.id)}
      >
        <IconEdit size={17} aria-hidden="true" />
      </Button>
    );
  }

  function stageDisplay(application: JobApplication) {
    const role = applicationRole(application);
    const stage = currentJobStage(application);
    return (
      <span
        role="status"
        aria-label={`Current stage for ${role.title} at ${role.companyName}`}
      >
        {application.status === 'active' ? (
          stage
        ) : (
          <StatusBadge
            tone={application.status === 'offer' ? 'success' : 'danger'}
            className={
              application.status === 'inactive'
                ? 'text-[color-mix(in_srgb,var(--destructive)_78%,var(--foreground))]'
                : undefined
            }
          >
            {stage}
          </StatusBadge>
        )}
      </span>
    );
  }
  const columns: ColumnDef<JobApplication>[] = [
    {
      id: 'details',
      accessorFn: (a) => categoryRank(applicationRole(a).category),
      // In the category filter's order: FAAMG first.
      sortDescFirst: false,
      header: 'Details',
      cell: ({ row }) => {
        const role = applicationRole(row.original);
        return (
          <JobDetailsButton
            row={row}
            title={role.title}
            category={role.category}
            history
          />
        );
      },
      enableColumnFilter: false,
      meta: { width: 4.5 },
    },
    {
      id: 'company',
      accessorFn: (a) => applicationRole(a).companyName,
      header: 'Company',
      cell: ({ row }) => (
        <ApplicationCompanyLink role={applicationRole(row.original)} />
      ),
      meta: { width: 10 },
    },
    {
      id: 'title',
      accessorFn: (a) => applicationRole(a).title,
      header: 'Job Title',
      cell: ({ row }) => {
        const role = applicationRole(row.original);
        return (
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate" title={role.title}>
              {role.title}
            </span>
            {role.isCustom && (
              <StatusBadge tone="muted" className="shrink-0">
                Private
              </StatusBadge>
            )}
          </div>
        );
      },
    },
    {
      id: 'type',
      accessorFn: (a) => applicationRole(a).jobType,
      header: 'Job Type',
      cell: ({ row }) =>
        jobTypes.find((t) => t.value === applicationRole(row.original).jobType)
          ?.label,
      meta: { width: 6, filterOptions: jobTypes },
    },
    {
      id: 'stage',
      accessorFn: currentJobStage,
      header: 'Current Stage',
      cell: ({ row }) => stageDisplay(row.original),
      meta: { width: 11, wrap: true },
    },
    {
      id: 'date',
      accessorFn: (a) => a.stages[0]?.date ?? '',
      header: 'Applied',
      cell: ({ row }) =>
        row.original.stages[0]
          ? formatCalendarDay(new Date(row.original.stages[0].date))
          : '—',
      meta: { width: 6.5 },
    },
    {
      id: 'edit',
      header: 'Edit',
      cell: ({ row }) => editButton(row.original),
      enableSorting: false,
      enableColumnFilter: false,
      enableHiding: false,
      meta: { width: 4.5, align: 'end' },
    },
  ];
  return (
    <>
      <DataTable
        key={focus ?? 'applications'}
        toolbarLead={toolbarLead}
        ariaLabel="My applications"
        data={ordered}
        columns={columns}
        getRowId={(a) => a.id}
        defaultExpanded={focus ? { [focus]: true } : false}
        loading={applications.isLoading}
        error={applications.isError}
        onRetry={() => void applications.refetch()}
        emptyTitle={
          status === 'all'
            ? 'No Applications'
            : `No ${jobApplicationStatuses.find((s) => s.value === status)?.label} Applications`
        }
        emptyMessage={
          applications.data?.length
            ? 'Choose another status to view your other applications.'
            : 'Mark a position as applied or add a private application to start tracking it.'
        }
        searchPlaceholder="Search your applications…"
        toolbarStart={
          <JobSelect
            label="Application Status Filter"
            compact
            value={status}
            options={[
              ...jobApplicationStatuses,
              { value: 'all', label: 'All' },
            ]}
            onChange={setStatus}
          />
        }
        renderExpanded={({ original }) => (
          <ApplicationHistory application={original} />
        )}
        renderCard={(row) => {
          const role = applicationRole(row.original);
          return (
            <div className="grid gap-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <JobDetailsButton
                    row={row}
                    title={role.title}
                    category={role.category}
                    history
                  />
                  <ApplicationCompanyLink role={role} />
                </div>
                {editButton(row.original)}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">{role.title}</h3>
                {role.isCustom && (
                  <StatusBadge tone="muted">Private</StatusBadge>
                )}
              </div>
              <p className="text-sm">{stageDisplay(row.original)}</p>
              {row.getIsExpanded() && (
                <ApplicationHistory
                  application={row.original}
                  showPositionTitle={false}
                />
              )}
            </div>
          );
        }}
      />
      {editing && (
        <JobApplicationForm
          application={editing}
          onClose={() => setEditingId(undefined)}
        />
      )}
    </>
  );
}

function ApplicationHistory({
  application,
  showPositionTitle = true,
}: {
  application: JobApplication;
  showPositionTitle?: boolean;
}) {
  const user = useJobsUser();
  const save = useJobActions(user?.id);
  const role = applicationRole(application);
  const [stage, setStage] = useState<JobStage | 'new'>();
  const [remove, setRemove] = useState<JobStage | 'application'>();
  const appliedNotes = application.stages
    .filter((s) => (s.initial || isMergedAppliedNote(s)) && s.notes.trim())
    .sort(compareJobStageDates);
  return (
    <section
      className="grid min-w-0 max-w-[calc(100cqw-2rem)] gap-4 min-[56rem]:sticky min-[56rem]:left-4"
      aria-label={`Application history for ${role.title}`}
    >
      <ApplicationOverview role={role} showTitle={showPositionTitle} />
      <PositionNotes notes={role.notes} />
      <ol
        className="divide-y border-t border-border"
        aria-label="Application stages"
      >
        {application.stages
          .filter((s) => !isMergedAppliedNote(s))
          .map((s) => (
            <li key={s.id} className="grid gap-2 py-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="grid gap-1">
                  <h4 className="font-semibold break-words">{s.title}</h4>
                  {s.date && (
                    <time
                      className="text-sm text-muted-foreground"
                      dateTime={s.date}
                    >
                      {formatCalendarDay(new Date(s.date))}
                    </time>
                  )}
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Actions for ${s.title}`}
                      />
                    }
                  >
                    <IconDotsVertical size={18} aria-hidden="true" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuItem onClick={() => setStage(s)}>
                      <IconEdit size={17} aria-hidden="true" />
                      {s.initial ? 'Edit Applied' : 'Edit Stage'}
                    </DropdownMenuItem>
                    {!s.initial && (
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => setRemove(s)}
                      >
                        <IconTrash size={17} aria-hidden="true" /> Remove Stage
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              {s.initial
                ? appliedNotes.length > 0 && (
                    <div className="grid gap-1.5">
                      <p className="text-sm font-medium">Notes</p>
                      {appliedNotes.map((note) => (
                        <JobText key={note.id} text={note.notes} />
                      ))}
                    </div>
                  )
                : s.notes && <JobText text={s.notes} />}
            </li>
          ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          variant="destructive"
          size="sm"
          className="text-[color-mix(in_srgb,var(--destructive)_78%,var(--foreground))]"
          onClick={() => setRemove('application')}
        >
          <IconTrash size={16} aria-hidden="true" />
          Remove Application
        </Button>
        <Button size="sm" onClick={() => setStage('new')}>
          <IconPlus size={16} aria-hidden="true" />
          Add Stage
        </Button>
      </div>
      {stage && (
        <StageForm
          application={application}
          stage={stage === 'new' ? undefined : stage}
          onClose={() => setStage(undefined)}
        />
      )}
      {remove && (
        <NamedConfirmation
          open
          name={remove === 'application' ? role.title : remove.title}
          title={
            remove === 'application'
              ? `Remove application for ${role.companyName} (${role.title})?`
              : `Remove stage “${remove.title}”?`
          }
          actionLabel={
            remove === 'application' ? 'Remove Application' : 'Remove Stage'
          }
          confirmLabel="Confirm"
          requireTyping={false}
          description={
            remove === 'application'
              ? 'This removes your application and all its private stage notes.'
              : 'This removes the stage and its private notes.'
          }
          onOpenChange={(open) => {
            if (!open) setRemove(undefined);
          }}
          onConfirm={() =>
            save(
              `/me/job-applications/${application.id}${remove === 'application' ? '' : `/stages/${remove.id}`}`,
              'DELETE',
            ).then(() => undefined)
          }
        />
      )}
    </section>
  );
}
