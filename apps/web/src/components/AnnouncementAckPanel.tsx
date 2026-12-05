import {
  IconAlertTriangle,
  IconCheck,
  IconCircleCheck,
} from '@tabler/icons-react';
import { useEffect, useId, useRef, useState } from 'react';

import { ANNOUNCEMENT_REACTIONS } from '@/announcements';
import { useAcknowledgeAnnouncement } from '@/api/announcements';
import type {
  Announcement,
  AnnouncementAckConfigReaction,
} from '@/api/generated/models';
import { InlineNotice } from '@/components/StatusViews';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { formatDateTime } from '@/utils';

export function AnnouncementAckPanel({
  announcement,
}: {
  announcement: Announcement;
}) {
  const acknowledge = useAcknowledgeAnnouncement();
  const [keyword, setKeyword] = useState('');
  const [answers, setAnswers] = useState<(number | null)[]>(() =>
    (announcement.ackChallenge?.questions ?? []).map(() => null),
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const keywordInputRef = useRef<HTMLInputElement>(null);
  const keywordFieldId = useId();

  useEffect(() => {
    if (!feedback) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    feedbackRef.current?.scrollIntoView?.({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'center',
    });
  }, [feedback]);

  if (!announcement.targeted || announcement.ackMode === 'none') return null;

  if (announcement.acknowledgedAt) {
    return (
      <InlineNotice tone="success">
        <IconCircleCheck size={18} aria-hidden="true" />
        <span>
          Acknowledged on {formatDateTime(announcement.acknowledgedAt)}.
        </span>
      </InlineNotice>
    );
  }

  const submitButton = async () => {
    setFeedback(null);
    try {
      await acknowledge.mutateAsync({
        announcementId: announcement.id,
        submission: {},
      });
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : 'Unable to record acknowledgement.',
      );
    }
  };

  const submitKeyword = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = keyword.trim();
    if (!trimmed) {
      setFeedback('Enter the keyword from the announcement.');
      keywordInputRef.current?.focus();
      return;
    }
    setFeedback(null);
    try {
      const result = await acknowledge.mutateAsync({
        announcementId: announcement.id,
        submission: { keyword: trimmed },
      });
      if (!result.acknowledged) {
        setFeedback(
          result.message ??
            'That keyword does not match. Check the announcement and try again.',
        );
        setKeyword('');
        keywordInputRef.current?.focus();
      }
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : 'Unable to verify your keyword.',
      );
    }
  };

  const submitReaction = async (reaction: AnnouncementAckConfigReaction) => {
    setFeedback(null);
    try {
      const result = await acknowledge.mutateAsync({
        announcementId: announcement.id,
        submission: { reaction },
      });
      if (!result.acknowledged) {
        setFeedback(
          result.message ??
            'Not that icon. Re-read the announcement to find the right reaction.',
        );
      }
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : 'Unable to verify your reaction.',
      );
    }
  };

  const questions = announcement.ackChallenge?.questions ?? [];
  const allAnswered =
    questions.length > 0 &&
    answers.length === questions.length &&
    answers.every((choice) => choice !== null);

  const submitQuiz = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!allAnswered) {
      setFeedback('Answer every question before submitting.');
      return;
    }
    setFeedback(null);
    try {
      const result = await acknowledge.mutateAsync({
        announcementId: announcement.id,
        submission: { answers: answers.map((choice) => choice ?? 0) },
      });
      if (!result.acknowledged) {
        setFeedback(
          result.message ??
            'Not all answers were right. Re-read the announcement and try again.',
        );
        // Reset every selection so the reader completes the check again.
        setAnswers(questions.map(() => null));
      }
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : 'Unable to verify your answers.',
      );
    }
  };

  return (
    <section
      aria-label="Acknowledgement Required"
      className="rounded-lg border border-border bg-muted/40 p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold tracking-tight">
          Acknowledgement Required
        </h3>
        <span className="text-xs font-medium text-muted-foreground">
          {announcement.ackMode === 'button' &&
            'Confirm once you have read this announcement.'}
          {announcement.ackMode === 'keyword' &&
            'Enter the keyword mentioned in the announcement.'}
          {announcement.ackMode === 'reaction' &&
            'Choose the icon mentioned in the announcement.'}
          {announcement.ackMode === 'quiz' &&
            'Answer every question correctly to acknowledge.'}
        </span>
      </div>

      {feedback ? (
        <div ref={feedbackRef} className="mb-3">
          <InlineNotice tone="danger">
            <IconAlertTriangle size={18} aria-hidden="true" />
            <span>{feedback}</span>
          </InlineNotice>
        </div>
      ) : null}

      {announcement.ackMode === 'button' ? (
        <Button
          type="button"
          disabled={acknowledge.isPending}
          onClick={() => void submitButton()}
        >
          <IconCheck size={17} aria-hidden="true" />
          {acknowledge.isPending ? 'Saving…' : 'Acknowledge Announcement'}
        </Button>
      ) : null}

      {announcement.ackMode === 'keyword' ? (
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(event) => void submitKeyword(event)}
        >
          <Field className="flex-1">
            <FieldLabel htmlFor={keywordFieldId}>
              Confirmation Keyword
            </FieldLabel>
            <Input
              id={keywordFieldId}
              ref={keywordInputRef}
              value={keyword}
              autoComplete="off"
              placeholder="Type the keyword from the message"
              onChange={(event) => {
                setKeyword(event.target.value);
                if (feedback) setFeedback(null);
              }}
            />
          </Field>
          <Button type="submit" disabled={acknowledge.isPending}>
            {acknowledge.isPending ? 'Checking…' : 'Confirm Keyword'}
          </Button>
        </form>
      ) : null}

      {announcement.ackMode === 'reaction' ? (
        <div
          className="grid grid-cols-2 gap-2 sm:grid-cols-3"
          role="group"
          aria-label="Choose a reaction icon"
        >
          {ANNOUNCEMENT_REACTIONS.map((option) => {
            const Icon = option.icon;
            return (
              <Button
                key={option.value}
                type="button"
                variant="outline"
                disabled={acknowledge.isPending}
                className="justify-start gap-2.5 bg-background"
                onClick={() => void submitReaction(option.value)}
              >
                <Icon size={18} aria-hidden="true" />
                <span>{option.label}</span>
              </Button>
            );
          })}
        </div>
      ) : null}

      {announcement.ackMode === 'quiz' ? (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => void submitQuiz(event)}
        >
          {questions.map((question, qIndex) => (
            <fieldset
              key={`${announcement.id}-q-${qIndex}`}
              className="m-0 border-0 p-0"
            >
              <legend className="mb-2 text-sm font-semibold text-foreground">
                {qIndex + 1}. {question.prompt}
              </legend>
              <div className="grid gap-1.5">
                {question.options.map((optionText, oIndex) => {
                  const checked = answers[qIndex] === oIndex;
                  const optionId = `${announcement.id}-q-${qIndex}-opt-${oIndex}`;
                  return (
                    <label
                      key={optionId}
                      htmlFor={optionId}
                      className={cn(
                        'flex min-h-10 cursor-pointer items-center gap-3 rounded-lg border border-border bg-background px-3 py-2 text-sm transition-colors hover:bg-muted/60',
                        checked && 'border-primary bg-muted',
                      )}
                    >
                      <input
                        id={optionId}
                        type="radio"
                        name={`announcement-quiz-${announcement.id}-${qIndex}`}
                        checked={checked}
                        onChange={() => {
                          setAnswers((prev) => {
                            const next = [...prev];
                            next[qIndex] = oIndex;
                            return next;
                          });
                          if (feedback) setFeedback(null);
                        }}
                        className="size-4 accent-primary"
                      />
                      <span>{optionText}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ))}
          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={acknowledge.isPending || !allAnswered}
            >
              {acknowledge.isPending ? 'Checking…' : 'Submit Answers'}
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
