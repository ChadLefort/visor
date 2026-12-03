import { parseTime } from '@internationalized/date';
import { useForm, useSelector } from '@tanstack/react-form';
import { Link } from '@tanstack/react-router';
import type {
  MemoryOverview,
  MemoryReviewInput,
  MemoryReviewSettings,
} from '@visor/shared/agents/memory';
import { EVERY_DAY } from '@visor/shared/crons/cron-schedule';
import type { AgentSettings } from '@visor/shared/types';
import { Button } from '@visor/ui/controls/controls';
import { draftForm, onDraftSubmit, resetDraft } from '@visor/ui/forms/form';
import { toast } from '@visor/ui/toasts/toast';
import { useEffect, useEffectEvent } from 'react';
import type { FC } from 'react';
import {
  DateInput,
  DateSegment,
  Form,
  Label,
  SwitchButton,
  SwitchField,
  TimeField,
} from 'react-aria-components';

import { VoiceModel } from '~/web/bot/VoiceModel';
import { DayPicker } from '~/web/shared/DayPicker';
import { browserTimeZone } from '~/web/shared/time-zone';
import { useNow } from '~/web/shared/useNow';

import { useRunReview, useSaveReview } from './memory-api';
import { REVIEW_ABOUT, REVIEW_TITLE } from './memory-parts';
import { reviewStatus } from './memory-words';

type ReviewDraft = {
  enabled: boolean;
  time: string;
  /** Every day is all seven, as the day picker shows it. */
  days: number[];
  /** No model is the default model. */
  model: AgentSettings | null;
};

const draftOf = (settings: MemoryReviewSettings): ReviewDraft => ({
  enabled: settings.enabled,
  time: settings.time,
  days: settings.days ?? EVERY_DAY,
  model: settings.model ?? null,
});

// Every day is left out, and the time is the browser's wall clock, as the heartbeat's is.
const inputOf = ({ days, ...draft }: ReviewDraft): MemoryReviewInput => ({
  ...draft,
  days: days.length === EVERY_DAY.length ? undefined : days,
  timeZone: browserTimeZone(),
});

const useReviewForm = (saved: MemoryReviewSettings, onEditingChange: (on: boolean) => void) => {
  const save = useSaveReview();

  const form = useForm({
    ...draftForm(draftOf(saved), (draft) =>
      draft.days.length ? undefined : 'Choose at least one day.',
    ),
    // An edit counts as unsaved, holding the page, until it's saved or discarded.
    listeners: { onChange: ({ formApi }) => onEditingChange(!formApi.state.isDefaultValue) },
    onSubmit: async ({ value }) => {
      await save.mutateAsync(inputOf(value), {
        // The draft stays in the form, so Save is there for another go.
        onError: (error) => toast.error("Couldn't save the review", { error }),
      });
      onEditingChange(false);
    },
  });

  const editingGone = useEffectEvent(() => onEditingChange(false));

  useEffect(() => () => editingGone(), []);

  const dirty = useSelector(form.store, (state) => !state.isDefaultValue);
  const canSubmit = useSelector(form.store, (state) => state.canSubmit);
  const saving = useSelector(form.store, (state) => state.isSubmitting);

  return { form, dirty, canSave: dirty && canSubmit, saving };
};

type ReviewFormProps = { saved: MemoryReviewSettings; onEditingChange: (on: boolean) => void };

// A switch inside the set saves with it, as Save does the rest.
const ReviewForm: FC<ReviewFormProps> = ({ saved, onEditingChange }) => {
  const { form, dirty, canSave, saving } = useReviewForm(saved, onEditingChange);

  return (
    <Form className="memory-review-form" onSubmit={onDraftSubmit(form)}>
      <form.Field name="enabled">
        {(field) => (
          <SwitchField
            isSelected={field.state.value}
            onChange={field.handleChange}
            isDisabled={saving}
          >
            <SwitchButton className="switch" data-setting-field>
              <span className="settings-switch-label memory-card-title" data-setting-label>
                <strong>{REVIEW_TITLE}</strong>
                <span>{REVIEW_ABOUT}</span>
              </span>
              <span className="switch-track" aria-hidden="true" />
            </SwitchButton>
          </SwitchField>
        )}
      </form.Field>
      <form.Field name="time">
        {(field) => (
          <TimeField
            className="field memory-review-time"
            value={parseTime(field.state.value)}
            onChange={(time) => time && field.handleChange(time.toString().slice(0, 5))}
            granularity="minute"
            hourCycle={24}
            isDisabled={saving}
          >
            <Label>Time</Label>
            <DateInput className="date-input">
              {(segment) => <DateSegment className="date-segment" segment={segment} />}
            </DateInput>
          </TimeField>
        )}
      </form.Field>
      <form.Field name="days">
        {(field) => (
          <DayPicker
            days={field.state.value}
            onChange={field.handleChange}
            isDisabled={saving}
            isRequired
          />
        )}
      </form.Field>
      <form.Field name="model">
        {(field) => (
          <VoiceModel
            value={field.state.value}
            onChange={field.handleChange}
            disabled={saving}
            purpose="For memory reviews"
            placeholder="Default model"
            chosen=""
            fallback=""
          />
        )}
      </form.Field>
      <div className="settings-actions memory-review-actions">
        <Button
          className="button button-quiet"
          isDisabled={!dirty || saving}
          onPress={() => {
            resetDraft(form);
            onEditingChange(false);
          }}
        >
          Discard
        </Button>
        <Button className="button button-primary" type="submit" isDisabled={!canSave || saving}>
          {saving ? 'Saving...' : 'Save'}
        </Button>
      </div>
    </Form>
  );
};

type ReviewFooterProps = { overview: MemoryOverview };

const ReviewFooter: FC<ReviewFooterProps> = ({ overview }) => {
  const run = useRunReview();
  const now = useNow();
  const { review, memories } = overview;
  const chats = review.runs[0]?.chats ?? [];
  const running = review.running || run.isPending;

  const nameOf = (id: string) => memories.find((memory) => memory.id === id)?.name ?? id;

  return (
    <footer className="memory-review-footer">
      <p className="settings-section-description" role="status">
        {reviewStatus(review, new Date(now)).map((line) => (
          <span key={line}>{line} </span>
        ))}
      </p>
      {chats.length > 0 && (
        <ul className="memory-review-chats" aria-label="Review chats">
          {chats.map(({ memory, chat }) => (
            <li key={chat}>
              <Link to="/chat/$key" params={{ key: chat }}>
                {nameOf(memory)}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Button
        className="button"
        isDisabled={running}
        onPress={() =>
          run.mutate(undefined, {
            onError: (error) => toast.error("Couldn't start a review", { error }),
          })
        }
      >
        {running ? 'Reviewing...' : 'Review now'}
      </Button>
    </footer>
  );
};

type ReviewCardProps = {
  overview: MemoryOverview;
  onEditingChange: (on: boolean) => void;
};

export const ReviewCard: FC<ReviewCardProps> = ({ overview, onEditingChange }) => (
  <section
    className="settings-section memory-card"
    data-setting-id="memory.review"
    data-off={!overview.enabled || undefined}
    aria-label={REVIEW_TITLE}
  >
    {/* A save, or a change elsewhere, starts the form over from what's saved. */}
    <ReviewForm
      key={JSON.stringify(overview.review.settings)}
      saved={overview.review.settings}
      onEditingChange={onEditingChange}
    />
    <ReviewFooter overview={overview} />
  </section>
);
