import {
  IconArrowLeft,
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconCircleCheck,
  IconDotsVertical,
  IconEdit,
  IconPin,
  IconPinnedOff,
  IconPlus,
  IconSearch,
  IconTrash,
  IconUsers,
} from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import {
  ACK_MODE_LABELS,
  announcementPreviewText,
  announcementTargetLabel,
  announcementTargetTitle,
  announcementTargetTone,
  canCreateAnnouncements,
  canViewAnnouncements,
} from '@/announcements';
import {
  useAnnouncementRecipients,
  useAnnouncements,
  useDeleteAnnouncement,
  useMarkAnnouncementRead,
  useUpdateAnnouncement,
} from '@/api/announcements';
import type {
  Announcement,
  AnnouncementRecipient,
} from '@/api/generated/models';
import { useCurrentUser, useSeasons } from '@/api/queries';
import { AnnouncementAckPanel } from '@/components/AnnouncementAckPanel';
import { AnnouncementFormDialog } from '@/components/AnnouncementFormDialog';
import { Avatar, Page, PageHeader, usePageTitle } from '@/components/Common';
import { NamedConfirmation } from '@/components/Dialogs';
import { RichTextContent } from '@/components/RichTextContent';
import { StatusBadge } from '@/components/StatusBadge';
import {
  EmptyState,
  ErrorState,
  InlineNotice,
  PageSkeleton,
} from '@/components/StatusViews';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { formatDate, formatDateTime, initials } from '@/utils';

type InboxFilter = 'all' | 'for_me' | 'action_needed';
type RecipientFilter = 'all' | 'acknowledged' | 'read' | 'unread';

export function AnnouncementsPage() {
  usePageTitle('Announcements');
  const { id: routeId } = useParams();
  const navigate = useNavigate();
  const userQuery = useCurrentUser();
  const allowed = canViewAnnouncements(userQuery.data);
  const announcementsQuery = useAnnouncements(allowed);
  const seasonsQuery = useSeasons(allowed);
  const markRead = useMarkAnnouncementRead();
  const updateAnnouncement = useUpdateAnnouncement();
  const deleteAnnouncement = useDeleteAnnouncement();

  const [filter, setFilter] = useState<InboxFilter>('all');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<{
    tone: 'success' | 'info' | 'warning';
    text: string;
  } | null>(null);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [deleting, setDeleting] = useState<Announcement | null>(null);

  const items = useMemo(
    () => announcementsQuery.data?.items ?? [],
    [announcementsQuery.data],
  );
  const unreadCount = announcementsQuery.data?.unreadCount ?? 0;

  const filteredItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === 'for_me' && !item.targeted) return false;
      if (filter === 'action_needed' && !item.needsAction) return false;
      if (!query) return true;
      const haystack = [
        item.title,
        item.author.name,
        announcementPreviewText(item.bodyHtml, 500),
        ...item.targets.map(announcementTargetLabel),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [items, filter, search]);

  const selected = useMemo(() => {
    if (routeId) {
      return items.find((item) => item.id === routeId) ?? null;
    }
    return filteredItems[0] ?? items[0] ?? null;
  }, [routeId, items, filteredItems]);

  const markedReadIds = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!selected || !selected.targeted || selected.readAt) return;
    if (markedReadIds.current.has(selected.id)) return;
    markedReadIds.current.add(selected.id);
    markRead.mutate(selected.id);
  }, [selected, markRead]);

  const canCreate = canCreateAnnouncements(userQuery.data);
  const mobileDetailOpen = Boolean(routeId);

  const handleTogglePin = async (announcement: Announcement) => {
    if (!announcement.ackConfig) return;
    setNotice(null);
    try {
      const updated = await updateAnnouncement.mutateAsync({
        announcementId: announcement.id,
        input: {
          title: announcement.title,
          bodyHtml: announcement.bodyHtml,
          pinned: !announcement.pinned,
          targets: announcement.targets.map((target) => ({
            kind: target.kind,
            ...(target.seasonId ? { seasonId: target.seasonId } : {}),
          })),
          ackMode: announcement.ackMode,
          ackConfig: announcement.ackConfig,
        },
      });
      setNotice({
        tone: 'success',
        text: updated.pinned
          ? 'Announcement pinned to the top of the list.'
          : 'Announcement unpinned.',
      });
    } catch (error) {
      setNotice({
        tone: 'warning',
        text:
          error instanceof Error
            ? error.message
            : 'Unable to update pin state.',
      });
    }
  };

  if (userQuery.isLoading || announcementsQuery.isLoading) {
    return <PageSkeleton label="Loading announcements" />;
  }

  if (announcementsQuery.isError) {
    return (
      <Page>
        <PageHeader title="Announcements" />
        <ErrorState
          title="Could Not Load Announcements"
          message="Try loading the inbox again."
          onRetry={() => void announcementsQuery.refetch()}
        />
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader
        title="Announcements"
        actions={
          canCreate && userQuery.data ? (
            <AnnouncementFormDialog
              user={userQuery.data}
              seasons={seasonsQuery.data?.items ?? []}
              trigger={
                <>
                  <IconPlus size={17} aria-hidden="true" /> New Announcement
                </>
              }
              onSaved={(saved) => {
                const emailDetail =
                  saved.emailsQueued !== undefined
                    ? ` Email notifications queued for ${saved.emailsQueued} ${saved.emailsQueued === 1 ? 'member' : 'members'}.`
                    : '';
                setNotice({
                  tone: 'success',
                  text: `Announcement published.${emailDetail}`,
                });
                navigate(`/announcements/${saved.id}`);
              }}
            />
          ) : undefined
        }
      />

      <div className="flex flex-col gap-6">
        {notice ? (
          <InlineNotice tone={notice.tone}>
            <IconCheck size={18} aria-hidden="true" />
            <span>{notice.text}</span>
          </InlineNotice>
        ) : null}

        {items.length === 0 ? (
          <div className="rounded-xl border border-border bg-card">
            <EmptyState
              title="No Announcements"
              message={
                canCreate
                  ? 'Publish the first announcement to notify members.'
                  : 'Program announcements will appear here.'
              }
            />
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-border bg-card min-[56rem]:grid min-[56rem]:h-[calc(100svh-14.5rem)] min-[56rem]:min-h-[34rem] min-[56rem]:grid-cols-[minmax(19rem,24rem)_minmax(0,1fr)]">
            {/* Left pane: message list */}
            <section
              aria-label="Announcements list"
              className={cn(
                'flex min-h-0 flex-col border-border min-[56rem]:border-r',
                mobileDetailOpen && 'max-[56rem]:hidden',
              )}
            >
              <div className="flex flex-col gap-2.5 border-b border-border p-3">
                <div className="relative">
                  <IconSearch
                    size={16}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
                  />
                  <label className="sr-only" htmlFor="announcements-search">
                    Search announcements
                  </label>
                  <Input
                    id="announcements-search"
                    value={search}
                    placeholder="Search announcements…"
                    className="pl-9"
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </div>
                <Tabs
                  value={filter}
                  onValueChange={(value) => setFilter(value as InboxFilter)}
                >
                  <TabsList className="w-full">
                    <TabsTrigger value="all">All</TabsTrigger>
                    <TabsTrigger value="for_me">For Me</TabsTrigger>
                    <TabsTrigger value="action_needed">
                      Action Needed
                      {unreadCount > 0 ? (
                        <span className="ml-1 rounded-sm bg-destructive-soft px-1.5 text-xs font-semibold text-destructive tabular-nums">
                          {unreadCount}
                        </span>
                      ) : null}
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-border">
                {filteredItems.length === 0 ? (
                  <div className="p-6 text-center text-sm text-muted-foreground">
                    No announcements match this filter.
                  </div>
                ) : (
                  filteredItems.map((item) => {
                    const isSelected = selected?.id === item.id;
                    return (
                      <Link
                        key={item.id}
                        to={`/announcements/${item.id}`}
                        aria-current={isSelected ? 'true' : undefined}
                        className={cn(
                          'flex flex-col gap-1.5 px-4 py-3.5 text-left text-foreground no-underline outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted',
                          isSelected && 'bg-muted',
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className={cn(
                              'flex min-w-0 items-center gap-1.5 text-sm leading-snug',
                              item.needsAction
                                ? 'font-semibold text-foreground'
                                : 'font-medium text-foreground',
                            )}
                          >
                            {item.pinned ? (
                              <IconPin
                                size={14}
                                aria-label="Pinned"
                                className="shrink-0 text-muted-foreground"
                              />
                            ) : null}
                            <span className="truncate">{item.title}</span>
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                            {formatDate(item.createdAt)}
                          </span>
                        </div>

                        <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                          {announcementPreviewText(item.bodyHtml)}
                        </p>

                        <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1">
                            {item.targets.map((target, index) => (
                              <StatusBadge
                                key={`${item.id}-t-${index}`}
                                tone={announcementTargetTone(target)}
                                title={announcementTargetTitle(target)}
                              >
                                {announcementTargetLabel(target)}
                              </StatusBadge>
                            ))}
                          </div>
                          {item.targeted ? (
                            item.needsAction ? (
                              <StatusBadge
                                tone="warning"
                                data-testid={`announcement-action-${item.id}`}
                              >
                                {item.ackMode === 'none'
                                  ? 'Unread'
                                  : 'Action Needed'}
                              </StatusBadge>
                            ) : item.acknowledgedAt ? (
                              <span
                                title={`Acknowledged on ${formatDateTime(item.acknowledgedAt)}`}
                                aria-label="Acknowledged"
                                className="inline-flex items-center text-success"
                              >
                                <IconCircleCheck size={16} aria-hidden="true" />
                              </span>
                            ) : null
                          ) : null}
                        </div>
                      </Link>
                    );
                  })
                )}
              </div>
            </section>

            {/* Right pane: reading & management panel */}
            <section
              aria-label="Announcement details"
              className={cn(
                'flex min-h-0 flex-col overflow-y-auto',
                !mobileDetailOpen && 'max-[56rem]:hidden',
              )}
            >
              {mobileDetailOpen ? (
                <div className="border-b border-border px-4 py-2.5 min-[56rem]:hidden">
                  <Link
                    to="/announcements"
                    className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                  >
                    <IconArrowLeft size={16} aria-hidden="true" /> All
                    Announcements
                  </Link>
                </div>
              ) : null}

              {selected ? (
                <div className="flex flex-col">
                  <div className="flex flex-col gap-4 border-b border-border p-5 sm:p-6">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-col gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
                            {selected.title}
                          </h2>
                          {selected.pinned ? (
                            <StatusBadge tone="neutral">Pinned</StatusBadge>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {selected.targets.map((target, index) => (
                            <StatusBadge
                              key={`${selected.id}-detail-t-${index}`}
                              tone={announcementTargetTone(target)}
                              title={announcementTargetTitle(target)}
                            >
                              {announcementTargetLabel(target)}
                            </StatusBadge>
                          ))}
                          {selected.targeted ? (
                            <StatusBadge tone="info">
                              Targeted at You
                            </StatusBadge>
                          ) : null}
                          {selected.canManage && selected.ackMode !== 'none' ? (
                            <StatusBadge tone="muted">
                              {ACK_MODE_LABELS[selected.ackMode]}
                            </StatusBadge>
                          ) : null}
                        </div>
                      </div>

                      {selected.canManage ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`More actions for ${selected.title}`}
                              />
                            }
                          >
                            <IconDotsVertical size={18} aria-hidden="true" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onClick={() => void handleTogglePin(selected)}
                            >
                              {selected.pinned ? (
                                <>
                                  <IconPinnedOff size={16} aria-hidden="true" />
                                  Unpin announcement
                                </>
                              ) : (
                                <>
                                  <IconPin size={16} aria-hidden="true" />
                                  Pin announcement
                                </>
                              )}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => setEditing(selected)}
                            >
                              <IconEdit size={16} aria-hidden="true" />
                              Edit announcement
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              variant="destructive"
                              onClick={() => setDeleting(selected)}
                            >
                              <IconTrash size={16} aria-hidden="true" />
                              Delete announcement
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                      <span className="flex items-center gap-2.5">
                        <Avatar
                          initials={initials(selected.author.name)}
                          avatarUrl={selected.author.avatarUrl}
                        />
                        <Link
                          to={`/people/${selected.author.slug}`}
                          className="font-medium text-foreground hover:underline"
                        >
                          {selected.author.name}
                        </Link>
                      </span>
                      <span className="flex flex-col leading-tight">
                        <span className="text-xs text-muted-foreground">
                          Posted
                        </span>
                        <span className="font-medium tabular-nums">
                          {formatDateTime(selected.createdAt)}
                        </span>
                      </span>
                      {selected.editedAt ? (
                        <span className="flex flex-col leading-tight">
                          <span className="text-xs text-muted-foreground">
                            Edited
                          </span>
                          <span className="font-medium tabular-nums">
                            {formatDateTime(selected.editedAt)}
                          </span>
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="p-5 sm:p-6">
                    <div className="max-w-[70ch]">
                      <RichTextContent
                        html={selected.bodyHtml}
                        empty="No announcement content."
                      />
                    </div>
                  </div>

                  {selected.targeted && selected.ackMode !== 'none' ? (
                    <div className="px-5 pb-5 sm:px-6 sm:pb-6">
                      <AnnouncementAckPanel
                        key={`${selected.id}:${selected.ackVersion}`}
                        announcement={selected}
                      />
                    </div>
                  ) : null}

                  {selected.canViewReport && selected.stats ? (
                    <AnnouncementReportSection
                      key={`report-${selected.id}`}
                      announcement={selected}
                    />
                  ) : null}
                </div>
              ) : (
                <EmptyState
                  title="Announcement Not Found"
                  message="Select an announcement from the list to read it."
                />
              )}
            </section>
          </div>
        )}
      </div>

      {editing && userQuery.data ? (
        <AnnouncementFormDialog
          open={Boolean(editing)}
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          user={userQuery.data}
          seasons={seasonsQuery.data?.items ?? []}
          initial={editing}
          onSaved={(saved) => {
            setEditing(null);
            const emailDetail =
              saved.emailsQueued !== undefined
                ? ` Email notifications queued for ${saved.emailsQueued} ${saved.emailsQueued === 1 ? 'member' : 'members'}.`
                : '';
            setNotice({
              tone: 'success',
              text: `Announcement updated.${emailDetail}`,
            });
          }}
        />
      ) : null}

      {deleting ? (
        <NamedConfirmation
          open={Boolean(deleting)}
          onOpenChange={(open) => {
            if (!open) setDeleting(null);
          }}
          name={deleting.title}
          title="Delete Announcement?"
          actionLabel="Delete Announcement"
          confirmLabel="Delete"
          requireTyping={false}
          description={`Remove "${deleting.title}" from everyone's inbox. This cannot be undone.`}
          onConfirm={async () => {
            const targetId = deleting.id;
            await deleteAnnouncement.mutateAsync(targetId);
            setDeleting(null);
            setNotice({ tone: 'info', text: 'Announcement deleted.' });
            if (routeId === targetId) {
              navigate('/announcements', { replace: true });
            }
          }}
        />
      ) : null}
    </Page>
  );
}

function AnnouncementReportSection({
  announcement,
}: {
  announcement: Announcement;
}) {
  const [expanded, setExpanded] = useState(false);
  const [statusFilter, setStatusFilter] = useState<RecipientFilter>('all');
  const [query, setQuery] = useState('');
  const recipientsQuery = useAnnouncementRecipients(announcement.id, expanded);

  const stats = announcement.stats!;
  const total = stats.recipientCount;
  const readPct = total > 0 ? Math.round((stats.readCount / total) * 100) : 0;
  const ackPct =
    total > 0 ? Math.round((stats.acknowledgedCount / total) * 100) : 0;
  const requiresAck = announcement.ackMode !== 'none';

  const visibleRecipients = useMemo(() => {
    const recipients = recipientsQuery.data?.items ?? [];
    const q = query.trim().toLowerCase();
    return recipients.filter((rec) => {
      if (statusFilter !== 'all' && rec.status !== statusFilter) return false;
      if (!q) return true;
      return (
        rec.name.toLowerCase().includes(q) || rec.slug.toLowerCase().includes(q)
      );
    });
  }, [recipientsQuery.data?.items, statusFilter, query]);

  return (
    <section
      aria-label="Read and Acknowledgement Report"
      className="flex flex-col gap-4 border-t border-border p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <IconUsers
            size={18}
            aria-hidden="true"
            className="text-muted-foreground"
          />
          <h3 className="text-base font-semibold tracking-tight">
            Delivery Report
          </h3>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? (
            <>
              <IconChevronUp size={16} aria-hidden="true" /> Hide Recipients
            </>
          ) : (
            <>
              <IconChevronDown size={16} aria-hidden="true" /> View Recipients (
              {total})
            </>
          )}
        </Button>
      </div>

      <div
        className={cn(
          'grid gap-4',
          requiresAck ? 'sm:grid-cols-2' : 'sm:grid-cols-1',
        )}
      >
        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="text-muted-foreground">Read</span>
            <span className="font-semibold tabular-nums">
              {stats.readCount} of {total} ({readPct}%)
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-sm bg-muted">
            <div
              className="h-full bg-primary transition-all"
              style={{ width: `${readPct}%` }}
            />
          </div>
        </div>

        {requiresAck ? (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="text-muted-foreground">Acknowledged</span>
              <span className="font-semibold tabular-nums">
                {stats.acknowledgedCount} of {total} ({ackPct}%)
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-sm bg-muted">
              <div
                className="h-full bg-success transition-all"
                style={{ width: `${ackPct}%` }}
              />
            </div>
          </div>
        ) : null}
      </div>

      {expanded ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <Tabs
              value={statusFilter}
              onValueChange={(value) =>
                setStatusFilter(value as RecipientFilter)
              }
            >
              <TabsList>
                <TabsTrigger value="all">All</TabsTrigger>
                {requiresAck ? (
                  <TabsTrigger value="acknowledged">Acknowledged</TabsTrigger>
                ) : null}
                <TabsTrigger value="read">
                  {requiresAck ? 'Read Only' : 'Read'}
                </TabsTrigger>
                <TabsTrigger value="unread">Unread</TabsTrigger>
              </TabsList>
            </Tabs>
            <Input
              aria-label="Filter recipients"
              placeholder="Filter people…"
              value={query}
              className="sm:w-56"
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>

          {recipientsQuery.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading recipients…</p>
          ) : recipientsQuery.isError ? (
            <p className="text-sm text-destructive">
              Could not load recipient details.
            </p>
          ) : visibleRecipients.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No matching recipients.
            </p>
          ) : (
            <ul className="m-0 list-none divide-y divide-border rounded-lg border border-border p-0">
              {visibleRecipients.map((rec) => (
                <RecipientRow
                  key={rec.userId}
                  recipient={rec}
                  requiresAck={requiresAck}
                />
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}

function RecipientRow({
  recipient,
  requiresAck,
}: {
  recipient: AnnouncementRecipient;
  requiresAck: boolean;
}) {
  const tone =
    recipient.status === 'acknowledged'
      ? 'success'
      : recipient.status === 'read'
        ? requiresAck
          ? 'warning'
          : 'success'
        : 'muted';
  const label =
    recipient.status === 'acknowledged'
      ? 'Acknowledged'
      : recipient.status === 'read'
        ? requiresAck
          ? 'Read Only'
          : 'Read'
        : 'Unread';

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
      <span className="flex min-w-0 items-center gap-2.5">
        <Avatar
          initials={initials(recipient.name)}
          avatarUrl={recipient.avatarUrl}
        />
        <Link
          to={`/people/${recipient.slug}`}
          className="truncate font-medium text-foreground hover:underline"
        >
          {recipient.name}
        </Link>
      </span>
      <div className="flex flex-wrap items-center gap-3">
        {recipient.failedAttempts > 0 ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {recipient.failedAttempts}{' '}
            {recipient.failedAttempts === 1 ? 'retry' : 'retries'}
          </span>
        ) : null}
        {recipient.acknowledgedAt ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {formatDateTime(recipient.acknowledgedAt)}
          </span>
        ) : recipient.readAt ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {formatDateTime(recipient.readAt)}
          </span>
        ) : null}
        <StatusBadge tone={tone}>{label}</StatusBadge>
      </div>
    </li>
  );
}
