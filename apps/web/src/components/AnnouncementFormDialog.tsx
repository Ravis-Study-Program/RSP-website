import { IconPlus, IconTrash, IconX } from '@tabler/icons-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import {
  ACK_MODE_LABELS,
  ANNOUNCEMENT_REACTIONS,
  isGlobalAnnouncementAdmin,
  manageableAnnouncementSeasons,
} from '@/announcements';
import {
  useCreateAnnouncement,
  useUpdateAnnouncement,
} from '@/api/announcements';
import type {
  Announcement,
  AnnouncementAckConfig,
  AnnouncementAckConfigReaction,
  AnnouncementAckMode,
  AnnouncementMutation,
  AnnouncementQuizQuestion,
  AnnouncementTargetInput,
} from '@/api/generated/models';
import { LabelHint } from '@/components/Common';
import { DialogCancel, FormDialog } from '@/components/Dialogs';
import { RichTextEditor } from '@/components/RichTextEditor';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { isBlankRichText } from '@/richText';
import type { CurrentUser, Season } from '@/types';

const MAX_QUIZ_QUESTIONS = 5;
const MIN_QUIZ_OPTIONS = 2;
const MAX_QUIZ_OPTIONS = 4;

type SeasonScopeKind = 'season_members' | 'season_students' | 'season_mentors';

const SEASON_SCOPE_LABELS: Record<SeasonScopeKind, string> = {
  season_members: 'All Season Members',
  season_students: 'Students',
  season_mentors: 'Mentors',
};

function emptyQuestion(): AnnouncementQuizQuestion {
  return { prompt: '', options: ['', '', '', ''], correctIndex: 0 };
}

interface FormState {
  title: string;
  bodyHtml: string;
  pinned: boolean;
  targetAll: boolean;
  targetCurrentMentors: boolean;
  targetGraduates: boolean;
  seasonTargets: { kind: SeasonScopeKind; seasonId: string }[];
  ackMode: AnnouncementAckMode;
  keyword: string;
  reaction: AnnouncementAckConfigReaction;
  questions: AnnouncementQuizQuestion[];
  requireReacknowledge: boolean;
  sendEmail: boolean;
  emailNote: string;
}

function initialFormState(
  initial: Announcement | undefined,
  globalAdmin: boolean,
  seasons: Season[],
): FormState {
  if (!initial) {
    const defaultSeason = seasons[0];
    return {
      title: '',
      bodyHtml: '',
      pinned: false,
      targetAll: globalAdmin,
      targetCurrentMentors: false,
      targetGraduates: false,
      seasonTargets:
        !globalAdmin && defaultSeason
          ? [{ kind: 'season_students', seasonId: defaultSeason.id }]
          : [],
      ackMode: 'none',
      keyword: '',
      reaction: 'star',
      questions: [emptyQuestion()],
      requireReacknowledge: false,
      sendEmail: false,
      emailNote: '',
    };
  }
  const hasAll = initial.targets.some((target) => target.kind === 'all');
  const seasonTargets = initial.targets
    .filter(
      (
        target,
      ): target is typeof target & {
        kind: SeasonScopeKind;
        seasonId: string;
      } =>
        Boolean(target.seasonId) &&
        (target.kind === 'season_members' ||
          target.kind === 'season_students' ||
          target.kind === 'season_mentors'),
    )
    .map((target) => ({ kind: target.kind, seasonId: target.seasonId }));
  const questions =
    initial.ackConfig?.questions && initial.ackConfig.questions.length > 0
      ? initial.ackConfig.questions.map((q) => ({
          prompt: q.prompt,
          options: [...q.options],
          correctIndex: q.correctIndex,
        }))
      : [emptyQuestion()];
  return {
    title: initial.title,
    bodyHtml: initial.bodyHtml,
    pinned: initial.pinned,
    targetAll: hasAll,
    targetCurrentMentors: initial.targets.some(
      (target) => target.kind === 'current_mentors',
    ),
    targetGraduates: initial.targets.some(
      (target) => target.kind === 'graduates',
    ),
    seasonTargets,
    ackMode: initial.ackMode,
    keyword: initial.ackConfig?.keyword ?? '',
    reaction: initial.ackConfig?.reaction ?? 'star',
    questions,
    requireReacknowledge: false,
    sendEmail: false,
    emailNote: '',
  };
}

export function AnnouncementFormDialog({
  user,
  seasons,
  initial,
  trigger,
  open: controlledOpen,
  onOpenChange,
  onSaved,
}: {
  user: CurrentUser;
  seasons: Season[];
  initial?: Announcement;
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSaved: (saved: Announcement) => void;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const controlled = controlledOpen !== undefined;
  const open = controlled ? controlledOpen : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (!controlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  const globalAdmin = isGlobalAnnouncementAdmin(user);
  const allowedSeasons = manageableAnnouncementSeasons(user, seasons);
  const [formKey, setFormKey] = useState(0);

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        if (next) setFormKey((k) => k + 1);
        setOpen(next);
      }}
      title={initial ? 'Edit Announcement' : 'New Announcement'}
      trigger={trigger}
      contentClassName="sm:max-w-2xl max-h-[90svh] overflow-y-auto"
    >
      <AnnouncementFormBody
        key={`${initial?.id ?? 'new'}-${formKey}`}
        initial={initial}
        globalAdmin={globalAdmin}
        allowedSeasons={allowedSeasons}
        onSaved={(saved) => {
          setOpen(false);
          onSaved(saved);
        }}
      />
    </FormDialog>
  );
}

function AnnouncementFormBody({
  initial,
  globalAdmin,
  allowedSeasons,
  onSaved,
}: {
  initial?: Announcement;
  globalAdmin: boolean;
  allowedSeasons: Season[];
  onSaved: (saved: Announcement) => void;
}) {
  const createMutation = useCreateAnnouncement();
  const updateMutation = useUpdateAnnouncement();
  const pending = createMutation.isPending || updateMutation.isPending;

  const [state, setState] = useState<FormState>(() =>
    initialFormState(initial, globalAdmin, allowedSeasons),
  );
  const [pickerSeasonId, setPickerSeasonId] = useState(
    () => allowedSeasons[0]?.id ?? '',
  );
  const [pickerScope, setPickerScope] =
    useState<SeasonScopeKind>('season_students');
  const [error, setError] = useState('');
  const seededCoordinatorDefault = useRef(
    Boolean(initial) || globalAdmin || allowedSeasons.length > 0,
  );
  const effectivePickerSeasonId = pickerSeasonId || allowedSeasons[0]?.id || '';

  useEffect(() => {
    if (seededCoordinatorDefault.current || allowedSeasons.length === 0) return;
    seededCoordinatorDefault.current = true;
    const defaultSeason = allowedSeasons[0];
    setState((prev) =>
      prev.seasonTargets.length > 0
        ? prev
        : {
            ...prev,
            seasonTargets: [
              { kind: 'season_students', seasonId: defaultSeason.id },
            ],
          },
    );
  }, [allowedSeasons]);

  const formId = useId();
  const seasonsById = new Map(
    allowedSeasons.map((season) => [season.id, season]),
  );

  const addSeasonTarget = () => {
    if (!effectivePickerSeasonId) return;
    setState((prev) => {
      const exists = prev.seasonTargets.some(
        (item) =>
          item.seasonId === effectivePickerSeasonId &&
          item.kind === pickerScope,
      );
      if (exists) return prev;
      return {
        ...prev,
        targetAll: false,
        seasonTargets: [
          ...prev.seasonTargets,
          { kind: pickerScope, seasonId: effectivePickerSeasonId },
        ],
      };
    });
    setError('');
  };

  const removeSeasonTarget = (seasonId: string, kind: SeasonScopeKind) => {
    setState((prev) => ({
      ...prev,
      seasonTargets: prev.seasonTargets.filter(
        (item) => !(item.seasonId === seasonId && item.kind === kind),
      ),
    }));
  };

  const buildTargets = (): AnnouncementTargetInput[] => {
    if (globalAdmin && state.targetAll) {
      return [{ kind: 'all' }];
    }
    const targets: AnnouncementTargetInput[] = [];
    if (globalAdmin && state.targetCurrentMentors) {
      targets.push({ kind: 'current_mentors' });
    }
    if (globalAdmin && state.targetGraduates) {
      targets.push({ kind: 'graduates' });
    }
    for (const item of state.seasonTargets) {
      targets.push({ kind: item.kind, seasonId: item.seasonId });
    }
    return targets;
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');

    const title = state.title.trim();
    if (!title) {
      setError('Enter a title for the announcement.');
      return;
    }
    if (isBlankRichText(state.bodyHtml)) {
      setError('Enter the announcement message.');
      return;
    }
    const targets = buildTargets();
    if (targets.length === 0) {
      setError('Choose at least one target audience.');
      return;
    }

    let ackConfig: AnnouncementAckConfig = {};
    if (state.ackMode === 'keyword') {
      const kw = state.keyword.trim();
      if (!kw) {
        setError('Enter the secret keyword readers must type.');
        return;
      }
      ackConfig = { keyword: kw };
    } else if (state.ackMode === 'reaction') {
      ackConfig = { reaction: state.reaction };
    } else if (state.ackMode === 'quiz') {
      if (
        state.questions.length < 1 ||
        state.questions.length > MAX_QUIZ_QUESTIONS
      ) {
        setError(`Add between 1 and ${MAX_QUIZ_QUESTIONS} quiz questions.`);
        return;
      }
      const cleanedQuestions: AnnouncementQuizQuestion[] = [];
      for (let i = 0; i < state.questions.length; i += 1) {
        const q = state.questions[i];
        const prompt = q.prompt.trim();
        if (!prompt) {
          setError(`Enter the prompt for Question ${i + 1}.`);
          return;
        }
        const options = q.options.map((opt) => opt.trim());
        if (options.some((opt) => !opt)) {
          setError(`Fill in every option for Question ${i + 1}.`);
          return;
        }
        if (q.correctIndex < 0 || q.correctIndex >= options.length) {
          setError(`Choose the correct answer for Question ${i + 1}.`);
          return;
        }
        cleanedQuestions.push({
          prompt,
          options,
          correctIndex: q.correctIndex,
        });
      }
      ackConfig = { questions: cleanedQuestions };
    }

    const payload: AnnouncementMutation = {
      title,
      bodyHtml: state.bodyHtml,
      pinned: state.pinned,
      targets,
      ackMode: state.ackMode,
      ackConfig,
      ...(initial && state.ackMode !== 'none'
        ? { requireReacknowledge: state.requireReacknowledge }
        : {}),
      ...(state.sendEmail
        ? {
            sendEmail: true,
            ...(state.emailNote.trim()
              ? { emailNote: state.emailNote.trim() }
              : {}),
          }
        : {}),
    };

    try {
      const saved = initial
        ? await updateMutation.mutateAsync({
            announcementId: initial.id,
            input: payload,
          })
        : await createMutation.mutateAsync(payload);
      onSaved(saved);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to save the announcement.',
      );
    }
  };

  const ackModeItems = (
    ['none', 'button', 'keyword', 'reaction', 'quiz'] as AnnouncementAckMode[]
  ).map((value) => ({
    value,
    label: ACK_MODE_LABELS[value],
  }));

  const seasonItems = allowedSeasons.map((season) => ({
    value: season.id,
    label: `${season.name} (${season.status === 'open' ? 'Open' : 'Closed'})`,
  }));

  const scopeItems = (
    ['season_students', 'season_mentors', 'season_members'] as SeasonScopeKind[]
  ).map((value) => ({
    value,
    label: SEASON_SCOPE_LABELS[value],
  }));

  const modeChanged =
    Boolean(initial) &&
    state.ackMode !== 'none' &&
    initial?.ackMode !== state.ackMode;

  return (
    <form
      className="mt-4 flex flex-col gap-5"
      onSubmit={(e) => void handleSubmit(e)}
    >
      <Field>
        <FieldLabel htmlFor={`${formId}-title`}>Title</FieldLabel>
        <Input
          id={`${formId}-title`}
          value={state.title}
          maxLength={200}
          placeholder="Week 3 seminar schedule"
          onChange={(event) =>
            setState((prev) => ({ ...prev, title: event.target.value }))
          }
        />
      </Field>

      <Field orientation="horizontal" className="items-center gap-2.5">
        <Checkbox
          id={`${formId}-pinned`}
          checked={state.pinned}
          onCheckedChange={(checked) =>
            setState((prev) => ({ ...prev, pinned: Boolean(checked) }))
          }
        />
        <FieldLabel
          htmlFor={`${formId}-pinned`}
          className="cursor-pointer font-normal"
        >
          Pin this announcement to the top of the list
        </FieldLabel>
      </Field>

      <div className="flex flex-col gap-3 rounded-lg border border-border p-3.5">
        <span className="text-sm font-medium">Target Audience</span>

        {globalAdmin ? (
          <div className="flex flex-col gap-2.5">
            <Field orientation="horizontal" className="items-center gap-2.5">
              <Checkbox
                id={`${formId}-target-all`}
                checked={state.targetAll}
                onCheckedChange={(checked) =>
                  setState((prev) => ({
                    ...prev,
                    targetAll: Boolean(checked),
                    ...(checked
                      ? {
                          targetCurrentMentors: false,
                          targetGraduates: false,
                          seasonTargets: [],
                        }
                      : {}),
                  }))
                }
              />
              <FieldLabel
                htmlFor={`${formId}-target-all`}
                className="cursor-pointer font-normal"
              >
                All members (active members, graduates and staff)
              </FieldLabel>
            </Field>

            {!state.targetAll ? (
              <div className="flex flex-col gap-2.5 border-t border-border pt-2.5">
                <Field
                  orientation="horizontal"
                  className="items-center gap-2.5"
                >
                  <Checkbox
                    id={`${formId}-target-mentors`}
                    checked={state.targetCurrentMentors}
                    onCheckedChange={(checked) =>
                      setState((prev) => ({
                        ...prev,
                        targetCurrentMentors: Boolean(checked),
                      }))
                    }
                  />
                  <FieldLabel
                    htmlFor={`${formId}-target-mentors`}
                    className="cursor-pointer font-normal"
                  >
                    Current mentors (open seasons)
                  </FieldLabel>
                </Field>
                <Field
                  orientation="horizontal"
                  className="items-center gap-2.5"
                >
                  <Checkbox
                    id={`${formId}-target-graduates`}
                    checked={state.targetGraduates}
                    onCheckedChange={(checked) =>
                      setState((prev) => ({
                        ...prev,
                        targetGraduates: Boolean(checked),
                      }))
                    }
                  />
                  <FieldLabel
                    htmlFor={`${formId}-target-graduates`}
                    className="cursor-pointer font-normal"
                  >
                    Graduates (alumni)
                  </FieldLabel>
                </Field>
              </div>
            ) : null}
          </div>
        ) : null}

        {!state.targetAll && allowedSeasons.length > 0 ? (
          <div
            className={cn(
              'flex flex-col gap-2.5',
              globalAdmin && 'border-t border-border pt-2.5',
            )}
          >
            <span className="text-xs font-medium text-muted-foreground">
              {globalAdmin
                ? 'Target a specific season'
                : 'Choose who in your open season should receive this'}
            </span>
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <Select
                items={seasonItems}
                value={effectivePickerSeasonId}
                onValueChange={(value) => {
                  if (value) setPickerSeasonId(value);
                }}
              >
                <SelectTrigger aria-label="Target season">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {seasonItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <Select
                items={scopeItems}
                value={pickerScope}
                onValueChange={(value) => {
                  if (value) setPickerScope(value as SeasonScopeKind);
                }}
              >
                <SelectTrigger aria-label="Target role in season">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {scopeItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="outline"
                onClick={addSeasonTarget}
                disabled={!effectivePickerSeasonId}
              >
                <IconPlus size={16} aria-hidden="true" /> Add
              </Button>
            </div>
            {state.seasonTargets.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {state.seasonTargets.map((item) => {
                  const seasonName =
                    seasonsById.get(item.seasonId)?.name ?? 'Season';
                  return (
                    <span
                      key={`${item.seasonId}:${item.kind}`}
                      className="inline-flex items-center gap-1 rounded-sm bg-muted px-2 py-0.5 text-xs font-semibold text-foreground"
                    >
                      <span>
                        {seasonName} ({SEASON_SCOPE_LABELS[item.kind]})
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${seasonName} ${SEASON_SCOPE_LABELS[item.kind]}`}
                        className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                        onClick={() =>
                          removeSeasonTarget(item.seasonId, item.kind)
                        }
                      >
                        <IconX size={13} aria-hidden="true" />
                      </button>
                    </span>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <RichTextEditor
        id={`${formId}-body`}
        label="Message"
        value={state.bodyHtml}
        onChange={(value) => setState((prev) => ({ ...prev, bodyHtml: value }))}
      />

      <div className="flex flex-col gap-3 rounded-lg border border-border p-3.5">
        <Field>
          <FieldLabel htmlFor={`${formId}-ack-mode`}>
            Acknowledgement Requirement
          </FieldLabel>
          <Select
            items={ackModeItems}
            value={state.ackMode}
            onValueChange={(value) => {
              if (value) {
                setState((prev) => ({
                  ...prev,
                  ackMode: value as AnnouncementAckMode,
                }));
              }
            }}
          >
            <SelectTrigger id={`${formId}-ack-mode`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {ackModeItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>

        {state.ackMode === 'keyword' ? (
          <Field>
            <FieldLabel htmlFor={`${formId}-keyword`}>
              Secret Keyword
            </FieldLabel>
            <Input
              id={`${formId}-keyword`}
              value={state.keyword}
              maxLength={80}
              placeholder="e.g. mergesort"
              onChange={(event) =>
                setState((prev) => ({ ...prev, keyword: event.target.value }))
              }
            />
            <p className="text-xs text-muted-foreground">
              Mention this word in the announcement text so targeted members
              know what to type. Matching is case-insensitive.
            </p>
          </Field>
        ) : null}

        {state.ackMode === 'reaction' ? (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Target Reaction Icon</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {ANNOUNCEMENT_REACTIONS.map((option) => {
                const Icon = option.icon;
                const selected = state.reaction === option.value;
                return (
                  <Button
                    key={option.value}
                    type="button"
                    variant={selected ? 'default' : 'outline'}
                    className="justify-start gap-2"
                    aria-pressed={selected}
                    onClick={() =>
                      setState((prev) => ({ ...prev, reaction: option.value }))
                    }
                  >
                    <Icon size={17} aria-hidden="true" />
                    <span>{option.label}</span>
                  </Button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              Tell targeted members in your message which icon to select to
              confirm they read it.
            </p>
          </div>
        ) : null}

        {state.ackMode === 'quiz' ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">
                Quiz Questions{' '}
                <LabelHint>
                  {state.questions.length} of {MAX_QUIZ_QUESTIONS}
                </LabelHint>
              </span>
              {state.questions.length < MAX_QUIZ_QUESTIONS ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setState((prev) => ({
                      ...prev,
                      questions: [...prev.questions, emptyQuestion()],
                    }))
                  }
                >
                  <IconPlus size={15} aria-hidden="true" /> Add Question
                </Button>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">
              Readers must answer every question correctly. A wrong attempt
              resets their selections until they pass all questions.
            </p>

            {state.questions.map((question, qIndex) => (
              <div
                key={`q-edit-${qIndex}`}
                className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <StatusBadge tone="neutral">
                    Question {qIndex + 1}
                  </StatusBadge>
                  {state.questions.length > 1 ? (
                    <Button
                      type="button"
                      variant="destructive"
                      size="icon-sm"
                      aria-label={`Remove question ${qIndex + 1}`}
                      onClick={() =>
                        setState((prev) => ({
                          ...prev,
                          questions: prev.questions.filter(
                            (_, index) => index !== qIndex,
                          ),
                        }))
                      }
                    >
                      <IconTrash size={15} aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
                <Field>
                  <FieldLabel htmlFor={`${formId}-q-${qIndex}-prompt`}>
                    Prompt
                  </FieldLabel>
                  <Input
                    id={`${formId}-q-${qIndex}-prompt`}
                    value={question.prompt}
                    maxLength={300}
                    placeholder="What time do Sunday seminars start?"
                    onChange={(event) => {
                      const nextPrompt = event.target.value;
                      setState((prev) => ({
                        ...prev,
                        questions: prev.questions.map((item, idx) =>
                          idx === qIndex
                            ? { ...item, prompt: nextPrompt }
                            : item,
                        ),
                      }));
                    }}
                  />
                </Field>
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Options (select the correct answer)
                    </span>
                    {question.options.length < MAX_QUIZ_OPTIONS ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() =>
                          setState((prev) => ({
                            ...prev,
                            questions: prev.questions.map((item, idx) =>
                              idx === qIndex
                                ? { ...item, options: [...item.options, ''] }
                                : item,
                            ),
                          }))
                        }
                      >
                        <IconPlus size={14} aria-hidden="true" /> Add Option
                      </Button>
                    ) : null}
                  </div>
                  {question.options.map((optionText, oIndex) => (
                    <div
                      key={`q-${qIndex}-opt-${oIndex}`}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="radio"
                        name={`${formId}-q-${qIndex}-correct`}
                        checked={question.correctIndex === oIndex}
                        aria-label={`Mark option ${oIndex + 1} of question ${qIndex + 1} as correct`}
                        onChange={() =>
                          setState((prev) => ({
                            ...prev,
                            questions: prev.questions.map((item, idx) =>
                              idx === qIndex
                                ? { ...item, correctIndex: oIndex }
                                : item,
                            ),
                          }))
                        }
                        className="size-4 shrink-0 accent-primary"
                      />
                      <Input
                        aria-label={`Question ${qIndex + 1} Option ${oIndex + 1}`}
                        value={optionText}
                        maxLength={200}
                        placeholder={`Option ${oIndex + 1}`}
                        onChange={(event) => {
                          const nextOpt = event.target.value;
                          setState((prev) => ({
                            ...prev,
                            questions: prev.questions.map((item, idx) =>
                              idx === qIndex
                                ? {
                                    ...item,
                                    options: item.options.map((opt, optIdx) =>
                                      optIdx === oIndex ? nextOpt : opt,
                                    ),
                                  }
                                : item,
                            ),
                          }));
                        }}
                      />
                      {question.options.length > MIN_QUIZ_OPTIONS ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Remove option ${oIndex + 1} of question ${qIndex + 1}`}
                          onClick={() =>
                            setState((prev) => ({
                              ...prev,
                              questions: prev.questions.map((item, idx) => {
                                if (idx !== qIndex) return item;
                                const nextOptions = item.options.filter(
                                  (_, optIdx) => optIdx !== oIndex,
                                );
                                const nextCorrect =
                                  item.correctIndex === oIndex
                                    ? 0
                                    : item.correctIndex > oIndex
                                      ? item.correctIndex - 1
                                      : item.correctIndex;
                                return {
                                  ...item,
                                  options: nextOptions,
                                  correctIndex: nextCorrect,
                                };
                              }),
                            }))
                          }
                        >
                          <IconX size={15} aria-hidden="true" />
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {initial && state.ackMode !== 'none' ? (
          <Field
            orientation="horizontal"
            className="items-center gap-2.5 border-t border-border pt-2.5"
          >
            <Checkbox
              id={`${formId}-reack`}
              checked={modeChanged || state.requireReacknowledge}
              disabled={modeChanged}
              onCheckedChange={(checked) =>
                setState((prev) => ({
                  ...prev,
                  requireReacknowledge: Boolean(checked),
                }))
              }
            />
            <FieldLabel
              htmlFor={`${formId}-reack`}
              className="cursor-pointer font-normal"
            >
              {modeChanged
                ? 'Changing the acknowledgement type requires targeted members to acknowledge again'
                : 'Require targeted members to acknowledge this updated announcement again'}
            </FieldLabel>
          </Field>
        ) : null}
      </div>

      <div className="flex flex-col gap-3 rounded-lg border border-border p-3.5">
        <Field orientation="horizontal" className="items-center gap-2.5">
          <Checkbox
            id={`${formId}-send-email`}
            checked={state.sendEmail}
            onCheckedChange={(checked) =>
              setState((prev) => ({ ...prev, sendEmail: Boolean(checked) }))
            }
          />
          <FieldLabel
            htmlFor={`${formId}-send-email`}
            className="cursor-pointer font-normal"
          >
            Email targeted members to check their RSP inbox
          </FieldLabel>
        </Field>
        {state.sendEmail ? (
          <Field>
            <FieldLabel htmlFor={`${formId}-email-note`}>
              Email Note <LabelHint>optional</LabelHint>
            </FieldLabel>
            <Textarea
              id={`${formId}-email-note`}
              maxLength={500}
              rows={2}
              value={state.emailNote}
              placeholder="Optional short note shown in the email before the inbox link."
              onChange={(event) =>
                setState((prev) => ({ ...prev, emailNote: event.target.value }))
              }
            />
          </Field>
        ) : null}
      </div>

      {error ? <FieldError>{error}</FieldError> : null}

      <div className="button-group">
        <DialogCancel />
        <Button type="submit" disabled={pending}>
          {pending
            ? initial
              ? 'Saving…'
              : 'Publishing…'
            : initial
              ? 'Save Changes'
              : 'Publish Announcement'}
        </Button>
      </div>
    </form>
  );
}
