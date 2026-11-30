import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { apiRequest } from '@/api/client';
import { demoMode } from '@/api/queries';
import type {
  Announcement,
  AnnouncementAckResult,
  AnnouncementAckSubmission,
  AnnouncementList,
  AnnouncementMutation,
  AnnouncementRecipientList,
  AnnouncementSummary,
} from '@/api/generated/models';

export const announcementsQueryKey = ['announcements'] as const;
export const announcementSummaryQueryKey = [
  'announcements',
  'summary',
] as const;
export const announcementRecipientsQueryKey = (id: string) =>
  ['announcements', id, 'recipients'] as const;

async function announcementRequest<T>(
  path: string,
  method = 'GET',
  body?: unknown,
): Promise<T> {
  if (demoMode) {
    const { demoAnnouncementRequest } =
      await import('@/data/announcementsDemo');
    return demoAnnouncementRequest(path, method, body) as T;
  }
  return apiRequest<T>(path, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

export function useAnnouncements(enabled = true) {
  return useQuery({
    queryKey: announcementsQueryKey,
    queryFn: () => announcementRequest<AnnouncementList>('/announcements'),
    enabled,
  });
}

export function useAnnouncementSummary(enabled = true) {
  return useQuery({
    queryKey: announcementSummaryQueryKey,
    queryFn: () =>
      announcementRequest<AnnouncementSummary>('/announcements/summary'),
    enabled,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
}

export function useAnnouncementRecipients(
  announcementId?: string,
  enabled = false,
) {
  return useQuery({
    queryKey: announcementRecipientsQueryKey(announcementId ?? ''),
    queryFn: () =>
      announcementRequest<AnnouncementRecipientList>(
        `/announcements/${encodeURIComponent(announcementId!)}/recipients`,
      ),
    enabled: Boolean(announcementId) && enabled,
  });
}

export function useMarkAnnouncementRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (announcementId: string) =>
      announcementRequest<void>(
        `/announcements/${encodeURIComponent(announcementId)}/read`,
        'POST',
      ),
    onSuccess: (_data, announcementId) => {
      void queryClient.invalidateQueries({ queryKey: announcementsQueryKey });
      void queryClient.invalidateQueries({
        queryKey: announcementSummaryQueryKey,
      });
      void queryClient.invalidateQueries({
        queryKey: announcementRecipientsQueryKey(announcementId),
      });
    },
  });
}

export function useAcknowledgeAnnouncement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      announcementId,
      submission,
    }: {
      announcementId: string;
      submission: AnnouncementAckSubmission;
    }) =>
      announcementRequest<AnnouncementAckResult>(
        `/announcements/${encodeURIComponent(announcementId)}/acknowledge`,
        'POST',
        submission,
      ),
    onSuccess: (_result, { announcementId }) => {
      void queryClient.invalidateQueries({ queryKey: announcementsQueryKey });
      void queryClient.invalidateQueries({
        queryKey: announcementSummaryQueryKey,
      });
      void queryClient.invalidateQueries({
        queryKey: announcementRecipientsQueryKey(announcementId),
      });
    },
  });
}

export function useCreateAnnouncement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AnnouncementMutation) =>
      announcementRequest<Announcement>('/announcements', 'POST', input),
    onSuccess: (created) => {
      queryClient.setQueryData<AnnouncementList>(
        announcementsQueryKey,
        (prev) => {
          if (!prev) return prev;
          const items = [
            created,
            ...prev.items.filter((item) => item.id !== created.id),
          ].sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return Date.parse(b.createdAt) - Date.parse(a.createdAt);
          });
          return {
            items,
            unreadCount: items.filter((item) => item.needsAction).length,
          };
        },
      );
      void queryClient.invalidateQueries({ queryKey: announcementsQueryKey });
      void queryClient.invalidateQueries({
        queryKey: announcementSummaryQueryKey,
      });
    },
  });
}

export function useUpdateAnnouncement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      announcementId,
      input,
    }: {
      announcementId: string;
      input: AnnouncementMutation;
    }) =>
      announcementRequest<Announcement>(
        `/announcements/${encodeURIComponent(announcementId)}`,
        'PATCH',
        input,
      ),
    onSuccess: (updated, { announcementId }) => {
      queryClient.setQueryData<AnnouncementList>(
        announcementsQueryKey,
        (prev) => {
          if (!prev) return prev;
          const items = prev.items
            .map((item) => (item.id === updated.id ? updated : item))
            .sort((a, b) => {
              if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
              return Date.parse(b.createdAt) - Date.parse(a.createdAt);
            });
          return {
            items,
            unreadCount: items.filter((item) => item.needsAction).length,
          };
        },
      );
      void queryClient.invalidateQueries({ queryKey: announcementsQueryKey });
      void queryClient.invalidateQueries({
        queryKey: announcementSummaryQueryKey,
      });
      void queryClient.invalidateQueries({
        queryKey: announcementRecipientsQueryKey(announcementId),
      });
    },
  });
}

export function useDeleteAnnouncement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (announcementId: string) =>
      announcementRequest<void>(
        `/announcements/${encodeURIComponent(announcementId)}`,
        'DELETE',
      ),
    onSuccess: (_data, announcementId) => {
      queryClient.setQueryData<AnnouncementList>(
        announcementsQueryKey,
        (prev) => {
          if (!prev) return prev;
          const items = prev.items.filter((item) => item.id !== announcementId);
          return {
            items,
            unreadCount: items.filter((item) => item.needsAction).length,
          };
        },
      );
      void queryClient.invalidateQueries({ queryKey: announcementsQueryKey });
      void queryClient.invalidateQueries({
        queryKey: announcementSummaryQueryKey,
      });
    },
  });
}
