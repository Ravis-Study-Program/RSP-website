import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState, type ReactNode } from 'react';

import { apiRequest } from '@/api/client';
import type {
  Enrollment,
  StudentLevelUpdate,
  StudentProfileUpdate,
  StudentRequirements,
} from '@/api/generated/models';
import {
  demoMode,
  demoStudentRequirements,
  usePracticeSettings,
} from '@/api/queries';
import { LabelHint } from '@/components/Common';
import { FormDialog } from '@/components/Dialogs';
import { studentLevels } from '@/studentLevels';
import type { Page, Person } from '@/types';
import { defaultPracticeGoals, defaultWeeklyTargets } from '@/utils';

const requirementKeys = [
  'easyMinutes',
  'mediumMinutes',
  'hardMinutes',
  'weeklyHours',
  'weeklyEasy',
  'weeklyMedium',
  'weeklyHard',
  'weeklyMocks',
] as const;
type Requirement = (typeof requirementKeys)[number];
type Drafts = Record<Requirement, string>;

const goalFields: { key: Requirement; label: string }[] = [
  { key: 'easyMinutes', label: 'Easy' },
  { key: 'mediumMinutes', label: 'Medium' },
  { key: 'hardMinutes', label: 'Hard' },
];

// LeetCode attempted and mock interviews taken or given each week; 0 is no
// target.
const weeklyLeetCodeFields: { key: Requirement; label: string }[] = [
  { key: 'weeklyEasy', label: 'Easy' },
  { key: 'weeklyMedium', label: 'Medium' },
  { key: 'weeklyHard', label: 'Hard' },
];
const maxWeeklyCount = 50;

function draftsFrom(requirements?: StudentRequirements): Drafts {
  // A weekly count can be 0 (no target), so only null and undefined are blank.
  const text = (value?: number | null) =>
    value === null || value === undefined ? '' : String(value);
  return Object.fromEntries(
    requirementKeys.map((key) => [key, text(requirements?.[key])]),
  ) as Drafts;
}

/** Blank follows the program default; otherwise a whole number in range. */
function invalid(value: string, max: number, min = 1) {
  if (!value) return false;
  return !/^\d+$/.test(value) || Number(value) < min || Number(value) > max;
}

/** The username rule students meet when they sign up. */
function invalidUsername(value: string) {
  return (
    value.length < 2 ||
    value.length > 50 ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
  );
}

/**
 * A student's details for their mentor or a coordinator: their name and
 * username (which students cannot change themselves), their level, their
 * own LeetCode time goals, their weekly hours, and the LeetCode problems
 * and mock interviews expected of them each week. A blank value follows the
 * program default set in Settings. Opened from a row menu.
 */
export function StudentDetailsDialog({
  seasonId,
  person,
  onChanged,
  open,
  onOpenChange,
}: {
  seasonId: string;
  person: Person;
  onChanged: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const levelId = useId();
  const levelItems = Object.entries(studentLevels).map(([value, label]) => ({
    label,
    value,
  }));
  const program = usePracticeSettings().data;
  const defaults: Record<Requirement, number> = {
    easyMinutes: program?.easyMinutes ?? defaultPracticeGoals.Easy,
    mediumMinutes: program?.mediumMinutes ?? defaultPracticeGoals.Medium,
    hardMinutes: program?.hardMinutes ?? defaultPracticeGoals.Hard,
    weeklyHours: program?.weeklyHours ?? defaultWeeklyTargets.hours,
    weeklyEasy: program?.weeklyEasy ?? defaultWeeklyTargets.easy,
    weeklyMedium: program?.weeklyMedium ?? defaultWeeklyTargets.medium,
    weeklyHard: program?.weeklyHard ?? defaultWeeklyTargets.hard,
    weeklyMocks: program?.weeklyMocks ?? defaultWeeklyTargets.mocks,
  };
  const enrollmentId = person.enrollmentId ?? '';
  const requirements = useQuery({
    queryKey: ['student-requirements', seasonId, enrollmentId],
    enabled: open && Boolean(enrollmentId),
    queryFn: async (): Promise<StudentRequirements> =>
      demoMode
        ? (demoStudentRequirements.get(enrollmentId) ?? {})
        : apiRequest<StudentRequirements>(
            `/seasons/${encodeURIComponent(seasonId)}/members/${encodeURIComponent(enrollmentId)}/requirements`,
          ),
  });
  const initialLevel =
    person.studentLevel && person.studentLevel !== 'not_applicable'
      ? person.studentLevel
      : 'beginner';
  const [level, setLevel] = useState<keyof typeof studentLevels>(initialLevel);
  const [name, setName] = useState(person.name);
  const [username, setUsername] = useState(person.slug);
  const [drafts, setDrafts] = useState<Drafts>(draftsFrom());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  // The saved requirements fill the fields once they load.
  useEffect(() => {
    if (requirements.data) setDrafts(draftsFrom(requirements.data));
  }, [requirements.data]);

  const saved = draftsFrom(requirements.data);
  const requirementsChanged = requirementKeys.some(
    (key) => drafts[key] !== saved[key],
  );
  const levelChanged = level !== person.studentLevel;
  const trimmedName = name.trim();
  const trimmedUsername = username.trim().toLowerCase();
  const profileChanged =
    trimmedName !== person.name || trimmedUsername !== person.slug;
  const nameInvalid = trimmedName.length < 1 || trimmedName.length > 100;
  const usernameInvalid = invalidUsername(trimmedUsername);
  const anyInvalid =
    nameInvalid ||
    usernameInvalid ||
    goalFields.some(({ key }) => invalid(drafts[key], 180)) ||
    invalid(drafts.weeklyHours, 168) ||
    [
      ...weeklyLeetCodeFields.map(({ key }) => key),
      'weeklyMocks' as const,
    ].some((key) => invalid(drafts[key], maxWeeklyCount, 0));

  const save = async () => {
    if (!enrollmentId) return;
    setPending(true);
    setError('');
    try {
      const memberPath = `/seasons/${encodeURIComponent(seasonId)}/members/${encodeURIComponent(enrollmentId)}`;
      if (profileChanged) {
        const body: StudentProfileUpdate = {
          name: trimmedName,
          slug: trimmedUsername,
        };
        const saved = demoMode
          ? body
          : await apiRequest<StudentProfileUpdate>(`${memberPath}/profile`, {
              method: 'PATCH',
              body: JSON.stringify(body),
            });
        queryClient.setQueryData<Page<Person>>(
          ['season-people', seasonId],
          (current) =>
            current
              ? {
                  ...current,
                  items: current.items.map((item) =>
                    item.enrollmentId === enrollmentId
                      ? { ...item, name: saved.name, slug: saved.slug }
                      : item,
                  ),
                }
              : current,
        );
      }
      if (levelChanged) {
        if (!demoMode) {
          const body: StudentLevelUpdate = { studentLevel: level };
          await apiRequest<Enrollment>(`${memberPath}/student-level`, {
            method: 'PATCH',
            body: JSON.stringify(body),
          });
        }
        queryClient.setQueryData<Page<Person>>(
          ['season-people', seasonId],
          (current) =>
            current
              ? {
                  ...current,
                  items: current.items.map((item) =>
                    item.enrollmentId === enrollmentId
                      ? { ...item, studentLevel: level }
                      : item,
                  ),
                }
              : current,
        );
      }
      if (requirementsChanged) {
        const value = (key: Requirement) =>
          drafts[key] === '' ? null : Number(drafts[key]);
        const body = Object.fromEntries(
          requirementKeys.map((key) => [key, value(key)]),
        ) as StudentRequirements;
        if (demoMode) demoStudentRequirements.set(enrollmentId, body);
        else
          await apiRequest<StudentRequirements>(`${memberPath}/requirements`, {
            method: 'PUT',
            body: JSON.stringify(body),
          });
        queryClient.setQueryData(
          ['student-requirements', seasonId, enrollmentId],
          body,
        );
        // Their Monday updates and profile show the new targets.
        void queryClient.invalidateQueries({
          queryKey: ['monday-mentor-reports', seasonId],
        });
        void queryClient.invalidateQueries({
          queryKey: ['user-practice-settings', person.id],
        });
      }
      if (!demoMode) {
        onChanged();
        void queryClient.invalidateQueries({
          queryKey: ['season-enrollments', seasonId],
        });
      }
      onOpenChange(false);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to save the student's details.",
      );
    } finally {
      setPending(false);
    }
  };

  const numberField = (
    key: Requirement,
    label: ReactNode,
    max: number,
    min = 1,
  ) => {
    const id = `${levelId}-${key}`;
    return (
      <Field key={key}>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          placeholder={String(defaults[key])}
          value={drafts[key]}
          disabled={pending || requirements.isLoading}
          aria-invalid={invalid(drafts[key], max, min)}
          onChange={(event) =>
            setDrafts((current) => ({ ...current, [key]: event.target.value }))
          }
        />
        {invalid(drafts[key], max, min) ? (
          <FieldError>
            Enter {min} to {max}, or leave blank.
          </FieldError>
        ) : null}
      </Field>
    );
  };

  return (
    <FormDialog
      title={`Edit Details · ${person.name}`}
      description="Blank goals and targets follow the program defaults in Settings."
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        onOpenChange(next);
        if (next) {
          setLevel(initialLevel);
          setName(person.name);
          setUsername(person.slug);
          setDrafts(draftsFrom(requirements.data));
          setError('');
        }
      }}
    >
      <div className="grid gap-4">
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <Field>
          <FieldLabel htmlFor={`${levelId}-name`}>Name</FieldLabel>
          <Input
            id={`${levelId}-name`}
            value={name}
            disabled={pending}
            aria-invalid={nameInvalid}
            onChange={(event) => setName(event.target.value)}
          />
          {nameInvalid ? <FieldError>Enter their name.</FieldError> : null}
        </Field>
        <Field>
          <FieldLabel htmlFor={`${levelId}-username`}>Username</FieldLabel>
          <Input
            id={`${levelId}-username`}
            value={username}
            autoCapitalize="none"
            autoComplete="off"
            disabled={pending}
            aria-invalid={usernameInvalid}
            onChange={(event) => setUsername(event.target.value)}
          />
          {usernameInvalid ? (
            <FieldError>
              Use 2–50 lowercase letters, numbers and single hyphens.
            </FieldError>
          ) : (
            <FieldDescription>
              Students can’t change their own name or username.
            </FieldDescription>
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor={levelId}>Student Level</FieldLabel>
          <Select
            items={levelItems}
            value={level}
            disabled={pending}
            onValueChange={(value) => {
              if (value) setLevel(value as keyof typeof studentLevels);
            }}
          >
            <SelectTrigger id={levelId} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {levelItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">
            Practice Goals <LabelHint>minutes</LabelHint>
          </legend>
          <div className="grid grid-cols-3 gap-3 max-[30rem]:grid-cols-1">
            {goalFields.map(({ key, label }) => numberField(key, label, 180))}
          </div>
        </fieldset>
        {numberField('weeklyHours', 'Weekly Hours', 168)}
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">
            Weekly LeetCode <LabelHint>attempted</LabelHint>
          </legend>
          <div className="grid grid-cols-3 gap-3 max-[30rem]:grid-cols-1">
            {weeklyLeetCodeFields.map(({ key, label }) =>
              numberField(key, label, maxWeeklyCount, 0),
            )}
          </div>
        </fieldset>
        {numberField(
          'weeklyMocks',
          <>
            Weekly Mock Interviews <LabelHint>taken or given</LabelHint>
          </>,
          maxWeeklyCount,
          0,
        )}
        <div className="button-group">
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={
              pending ||
              !enrollmentId ||
              anyInvalid ||
              (!levelChanged && !requirementsChanged && !profileChanged)
            }
            onClick={() => void save()}
          >
            {pending ? 'Saving…' : 'Save Details'}
          </Button>
        </div>
      </div>
    </FormDialog>
  );
}
