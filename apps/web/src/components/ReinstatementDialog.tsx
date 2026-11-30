import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { ApiError, apiRequest } from '@/api/client';
import type { Enrollment, EnrollmentPage } from '@/api/generated/models';
import { demoMode, seasonEnrollmentsQueryKey } from '@/api/queries';
import { DialogCancel, FormDialog } from '@/components/Dialogs';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { Page, Person } from '@/types';

/** Reinstates a kicked or withdrawn member in an open season. */
export function ReinstatementDialog({
  seasonId,
  person,
  removalReason,
  onReinstated,
  open,
  onOpenChange,
}: {
  seasonId?: string;
  person: Person;
  /** The recorded reason from their removal, shown to season admins. */
  removalReason?: string | null;
  onReinstated: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const recordedReason = removalReason?.trim() ?? '';
  const description =
    person.seasonRole === 'coordinator'
      ? 'They regain access to this season once two-factor authentication is configured. Your name and the reinstatement reason are recorded.'
      : 'They regain access to season resources and the directory immediately. Earlier mentor assignments stay ended and can be reassigned. Your name and the reinstatement reason are recorded.';

  const reinstate = async () => {
    if (demoMode) {
      if (seasonId && person.enrollmentId) {
        queryClient.setQueryData<EnrollmentPage>(
          seasonEnrollmentsQueryKey(seasonId),
          (current) =>
            current
              ? {
                  ...current,
                  items: current.items.map((item) =>
                    item.id === person.enrollmentId
                      ? {
                          ...item,
                          state: 'active',
                          assignmentState: 'active',
                          removalReason: null,
                        }
                      : item,
                  ),
                }
              : current,
        );
        queryClient.setQueryData<Page<Person>>(
          ['season-people', seasonId],
          (current) =>
            current
              ? {
                  ...current,
                  items: current.items.map((item) =>
                    item.id === person.id
                      ? {
                          ...item,
                          enrollmentState: 'active',
                          status:
                            item.seasonRole === 'student'
                              ? 'unassigned'
                              : 'active',
                        }
                      : item,
                  ),
                }
              : current,
        );
      }
      onReinstated();
      onOpenChange(false);
      return;
    }
    if (!seasonId || !person.enrollmentId) return;
    setPending(true);
    setError('');
    try {
      await apiRequest<Enrollment>(
        `/seasons/${encodeURIComponent(seasonId)}/members/${encodeURIComponent(person.enrollmentId)}/reinstate`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: reason.trim() }),
        },
      );
      await queryClient.invalidateQueries();
      onReinstated();
      onOpenChange(false);
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 409) {
        await queryClient.invalidateQueries();
        setError(
          'This membership changed elsewhere. The latest state has been loaded; close and reopen before trying again.',
        );
      } else {
        setError(
          requestError instanceof Error
            ? requestError.message
            : 'Unable to reinstate this member.',
        );
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <FormDialog
      title={`Reinstate ${person.name}?`}
      description={description}
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <div className="flex flex-col gap-4">
        {recordedReason ? (
          <Field>
            <FieldLabel htmlFor={`recorded-removal-reason-${person.id}`}>
              Recorded Removal Reason
            </FieldLabel>
            <Textarea
              id={`recorded-removal-reason-${person.id}`}
              readOnly
              value={recordedReason}
              className="text-muted-foreground"
            />
          </Field>
        ) : null}
        <Field>
          <FieldLabel htmlFor={`reinstate-reason-${person.id}`}>
            Reinstatement Reason
          </FieldLabel>
          <Textarea
            id={`reinstate-reason-${person.id}`}
            required
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`reinstate-confirm-${person.id}`}>
            Type <strong>{person.name}</strong> to confirm
          </FieldLabel>
          <Input
            id={`reinstate-confirm-${person.id}`}
            autoComplete="off"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
          />
        </Field>
        {error ? <FieldError>{error}</FieldError> : null}
        <div className="button-group">
          <DialogCancel />
          <Button
            variant="default"
            type="button"
            disabled={
              pending ||
              !reason.trim() ||
              confirmation !== person.name ||
              (!demoMode && (!seasonId || !person.enrollmentId))
            }
            onClick={() => void reinstate()}
          >
            {pending ? 'Reinstating…' : 'Reinstate Member'}
          </Button>
        </div>
      </div>
    </FormDialog>
  );
}
