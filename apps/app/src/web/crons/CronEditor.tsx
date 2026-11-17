import { DateFormatter } from '@internationalized/date';
import { useForm, useSelector } from '@tanstack/react-form';
import { nextRuns } from '@visor/shared/cron-schedule';
import {
  type Cron,
  type CronInput,
  CronInputSchema,
  type CronSchedule,
  CronScheduleSchema,
  SCRIPT_TIMEOUT_MINUTES,
} from '@visor/shared/crons';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/messages';
import { errorText } from '@visor/ui/api';
import { Input } from '@visor/ui/controls';
import { draftForm, draftProblem, submitDraft } from '@visor/ui/form';
import { FormModal } from '@visor/ui/FormModal';
import { UnitNumberField } from '@visor/ui/UnitNumberField';
import { type FC, useState } from 'react';
import {
  FieldError,
  Label,
  Radio,
  RadioGroup,
  Switch,
  Text,
  TextField,
} from 'react-aria-components';

import { VoiceModel } from '@/web/bot/VoiceModel';
import { useDashboardPart } from '@/web/data/dashboard';
import { useInstalledTools } from '@/web/data/installed-tools';
import { RepositoryPicker } from '@/web/repositories/RepositoryPicker';
import type { EditorSave } from '@/web/shared/markdown-editor/editor-save';
import { LazyMarkdownEditor } from '@/web/shared/markdown-editor/LazyMarkdownEditor';
import { browserTimeZone } from '@/web/shared/time-zone';

import { CronContext } from './CronContext';
import { DeleteCron } from './DeleteCron';
import { useCronAction } from './hooks';
import { draftFromSchedule, type ScheduleDraft, scheduleFromDraft } from './schedule-draft';
import { ScheduleFields } from './ScheduleFields';
import { ScriptPicker } from './ScriptPicker';
import './assets/crons.css';

export type CronTemplate = Pick<CronInput, 'name' | 'prompt' | 'schedule'> &
  Partial<Pick<CronInput, 'context' | 'project' | 'timeZone' | 'enabled'>>;

type CronEditorProps = {
  cron?: Cron;
  template?: CronTemplate;
  onClose: () => void;
};

const DISCORD_TARGETS = ['off', 'channel', 'dm'] as const;

type DiscordTarget = (typeof DISCORD_TARGETS)[number];

const RUNS_CHOICES = [
  { value: 'new', label: 'New chat each run' },
  { value: 'today', label: 'Continue today’s chat' },
  { value: 'unresolved', label: 'Continue until resolved' },
] as const;

type RunsChoice = (typeof RUNS_CHOICES)[number]['value'];

/** Everything the editor changes, with the schedule as its fields hold it. */
type CronDraft = Pick<CronInput, 'name' | 'prompt' | 'project' | 'enabled' | 'script' | 'model'> & {
  scriptTimeoutMinutes: number;
  discord: DiscordTarget;
  fast: boolean;
  sandboxed: boolean;
  keepFinishedRuns: boolean;
  reuseChat: RunsChoice;
  schedule: ScheduleDraft;
};

const discordTarget = (cron?: Cron): DiscordTarget => {
  if (!cron?.discord) return 'off';

  return cron.discordDm ? 'dm' : 'channel';
};

const initialDraft = (
  timeZone: string,
  cron: Cron | undefined,
  template: CronTemplate | undefined,
): CronDraft => ({
  name: cron?.name ?? template?.name ?? '',
  prompt: cron?.prompt ?? template?.prompt ?? '',
  project: cron?.project ?? template?.project,
  enabled: cron?.enabled ?? template?.enabled ?? true,
  discord: discordTarget(cron),
  script: cron?.script,
  scriptTimeoutMinutes: cron?.scriptTimeoutMinutes ?? SCRIPT_TIMEOUT_MINUTES,
  model: cron?.model,
  fast: cron?.fast ?? false,
  sandboxed: cron?.sandboxed ?? false,
  keepFinishedRuns: cron?.keepFinishedRuns ?? false,
  reuseChat: cron?.reuseChat ?? 'new',
  schedule: draftFromSchedule(cron?.schedule ?? template?.schedule, timeZone),
});

const validSchedule = (draft: ScheduleDraft) => {
  const checked = CronScheduleSchema.safeParse(scheduleFromDraft(draft));

  return checked.success ? checked.data : undefined;
};

const upcomingRuns = (draft: ScheduleDraft, timeZone: string, count = 3) => {
  const valid = validSchedule(draft);

  return valid ? nextRuns(valid, timeZone, new Date(), count) : [];
};

const cronProblem = (draft: CronDraft, timeZone: string) => {
  if (!draft.name.trim()) return 'Name the cron.';

  if (!draft.prompt.trim()) return 'Write a prompt.';

  if (
    draft.script &&
    !CronInputSchema.shape.scriptTimeoutMinutes.safeParse(draft.scriptTimeoutMinutes).success
  )
    return 'Use whole minutes from 1 to 60 for the script time limit.';

  if (!validSchedule(draft.schedule)) return 'Finish the schedule.';

  if (draft.enabled && !upcomingRuns(draft.schedule, timeZone, 1).length)
    return 'Pick a time in the future.';

  return undefined;
};

const cronInput = (draft: CronDraft, schedule: CronSchedule, timeZone: string) => ({
  name: draft.name.trim(),
  prompt: draft.prompt,
  schedule,
  timeZone,
  project: draft.project,
  ...(draft.discord === 'off' ? {} : { discord: true }),
  ...(draft.discord === 'dm' ? { discordDm: true } : {}),
  ...(draft.script
    ? { script: draft.script, scriptTimeoutMinutes: draft.scriptTimeoutMinutes }
    : {}),
  ...(draft.model ? { model: draft.model } : {}),
  ...(draft.fast ? { fast: true } : {}),
  ...(draft.sandboxed ? { sandboxed: true } : {}),
  ...(draft.keepFinishedRuns ? { keepFinishedRuns: true } : {}),
  ...(draft.reuseChat === 'new' ? {} : { reuseChat: draft.reuseChat }),
  enabled: draft.enabled,
});

const useCronForm = (
  cron: Cron | undefined,
  template: CronTemplate | undefined,
  onClose: () => void,
) => {
  // An edit keeps the zone the cron was made in, even from another machine.
  const timeZone = cron?.timeZone ?? template?.timeZone ?? browserTimeZone();
  // Fixed as the editor opens: a new schedule draft gets fresh row keys each time it's made.
  const [defaultValues] = useState(() => initialDraft(timeZone, cron, template));
  const actions = useCronAction();

  const form = useForm({
    ...draftForm(defaultValues, (draft) => cronProblem(draft, timeZone)),
    onSubmit: async ({ value }) => {
      const schedule = validSchedule(value.schedule);

      if (!schedule) return;

      const input = {
        ...cronInput(value, schedule, timeZone),
        context: cron?.context ?? template?.context,
      };

      await actions.mutateAsync(
        cron
          ? { action: 'edit', id: cron.id, input: { ...input, revision: cron.revision } }
          : { action: 'create', input },
      );
      onClose();
    },
  });

  const pending = useSelector(form.store, (state) => state.isSubmitting);
  const canSave = useSelector(form.store, (state) => state.canSubmit);
  // What keeps the draft from saving, for the prompt's focus mode, where the other fields are hidden.
  const problem = useSelector(form.store, (state) => draftProblem(state, state.errors[0]));

  return { form, timeZone, error: actions.error, pending, canSave, problem };
};

type CronForm = ReturnType<typeof useCronForm>;

// The dialog's Save, which the prompt's save key runs, from focus mode too.
const cronSave = (draft: CronForm, saveLabel: string): EditorSave => ({
  run: () => submitDraft(draft.form),
  label: draft.pending ? 'Saving...' : saveLabel,
  canSave: draft.canSave,
  error: draft.error ? errorText(draft.error) : draft.problem,
});

type CronDraftProps = { draft: CronForm };

const CronFields: FC<CronDraftProps & { saveLabel: string }> = ({ draft, saveLabel }) => {
  const { form, pending } = draft;

  return (
    <div className="form-modal-main">
      <form.Field name="name">
        {(field) => (
          <TextField
            className="field"
            value={field.state.value}
            onChange={field.handleChange}
            isRequired
            isDisabled={pending}
            maxLength={100}
            autoFocus
          >
            <Label>Name</Label>
            <Input placeholder="Morning briefing" />
            <FieldError />
          </TextField>
        )}
      </form.Field>
      <form.Field name="prompt">
        {(field) => (
          <LazyMarkdownEditor
            label="Prompt"
            value={field.state.value}
            onChange={field.handleChange}
            isDisabled={pending}
            maxLength={MAX_MESSAGE_LENGTH}
            placeholder="What should Visor do each time this runs?"
            save={cronSave(draft, saveLabel)}
          />
        )}
      </form.Field>
      <form.Field name="project">
        {(field) => (
          <div className="field">
            <RepositoryPicker
              value={field.state.value}
              onChange={field.handleChange}
              allowNone
              isDisabled={pending}
            />
          </div>
        )}
      </form.Field>
      <CronScript draft={draft} />
      <CronModel draft={draft} />
    </div>
  );
};

const CronScript: FC<CronDraftProps> = ({ draft: { form, pending } }) => {
  const script = useSelector(form.store, (state) => state.values.script);

  return (
    <>
      <form.Field name="script">
        {(field) => (
          <ScriptPicker
            value={field.state.value}
            onChange={field.handleChange}
            isDisabled={pending}
          />
        )}
      </form.Field>
      {script && (
        <form.Field name="scriptTimeoutMinutes">
          {(field) => (
            <UnitNumberField
              label="Script time limit"
              unit={{ one: 'minute', other: 'minutes' }}
              name={field.name}
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              minValue={1}
              maxValue={60}
              step={1}
              isDisabled={pending}
              isRequired
              steppers
            />
          )}
        </form.Field>
      )}
    </>
  );
};

const CronModel: FC<CronDraftProps> = ({ draft: { form, pending } }) => {
  const model = useSelector(form.store, (state) => state.values.model);
  const fast = useSelector(form.store, (state) => state.values.fast);

  return (
    <VoiceModel
      value={model ?? null}
      fast={fast}
      onChange={(next) => form.setFieldValue('model', next ?? undefined)}
      onFastChange={(next) => form.setFieldValue('fast', next)}
      disabled={pending}
      purpose="For this cron"
      chosen="Each run starts on this model."
      fallback="Runs use your default model."
    />
  );
};

const UpcomingRuns: FC<CronDraftProps> = ({ draft: { form, timeZone } }) => {
  const enabled = useSelector(form.store, (state) => state.values.enabled);
  const schedule = useSelector(form.store, (state) => state.values.schedule);
  const format = new DateFormatter('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone });

  if (!enabled) return <p className="cron-upcoming">Off. It won't run until you turn it on.</p>;

  const upcoming = upcomingRuns(schedule, timeZone);

  if (!upcoming.length) return <p className="cron-upcoming">Pick a time in the future.</p>;

  return (
    <div className="cron-upcoming">
      <span>Next runs</span>
      <ul>
        {upcoming.map((run) => (
          <li key={run.toISOString()}>{format.format(run)}</li>
        ))}
      </ul>
    </div>
  );
};

type DiscordFieldProps = {
  target: DiscordTarget;
  onChange: (target: DiscordTarget) => void;
  isDisabled: boolean;
};

// Shown once the bot is connected; a cron that already posts keeps its choice. The home channel
// is offered when there is one.
const DiscordField: FC<DiscordFieldProps> = ({ target, onChange, isDisabled }) => {
  const discord = useDashboardPart((dashboard) => dashboard.discord).data;

  if (!discord?.connected && target === 'off') return null;

  return (
    <RadioGroup
      className="field"
      value={target}
      onChange={(value) => {
        const next = DISCORD_TARGETS.find((item) => item === value);

        if (next) onChange(next);
      }}
      isDisabled={isDisabled}
    >
      <Label>Post replies to Discord</Label>
      <div className="segmented">
        <Radio className="segment" value="off">
          Off
        </Radio>
        {(discord?.home || target === 'channel') && (
          <Radio className="segment" value="channel">
            Home channel
          </Radio>
        )}
        <Radio className="segment" value="dm">
          DM
        </Radio>
      </div>
    </RadioGroup>
  );
};

type RunsFieldProps = {
  value: RunsChoice;
  onChange: (value: RunsChoice) => void;
  isDisabled: boolean;
};

// Unresolved means not archived yet: waiting on you, asking something, failed or kept visible.
const RunsField: FC<RunsFieldProps> = ({ value, onChange, isDisabled }) => (
  <RadioGroup
    className="field"
    value={value}
    onChange={(next) => {
      const choice = RUNS_CHOICES.find((item) => item.value === next);

      if (choice) onChange(choice.value);
    }}
    isDisabled={isDisabled}
  >
    <Label>Runs</Label>
    {RUNS_CHOICES.map((choice) => (
      <Radio key={choice.value} className="radio-row" value={choice.value}>
        <span className="radio-indicator" aria-hidden="true" />
        {choice.label}
      </Radio>
    ))}
    {value === 'unresolved' && (
      <Text slot="description">A new chat starts once the last one is archived.</Text>
    )}
  </RadioGroup>
);

const SandboxHint: FC = () => {
  const tools = useInstalledTools();

  if (tools?.sandbox !== false) return null;

  return (
    <p className="cron-hint" role="status">
      This machine has no working sandbox, so a sandboxed run&apos;s commands won&apos;t run.
      Install bubblewrap: <code>sudo apt install bubblewrap</code>,{' '}
      <code>sudo dnf install bubblewrap</code> or <code>sudo pacman -S bubblewrap</code>.
    </p>
  );
};

const CronSchedulePanel: FC<CronDraftProps> = ({ draft }) => {
  const { form, pending, timeZone } = draft;

  return (
    <aside className="form-modal-details" aria-label="Schedule">
      <form.Field name="schedule">
        {(field) => (
          <ScheduleFields
            draft={field.state.value}
            onChange={field.handleChange}
            isDisabled={pending}
            timeZone={timeZone}
          />
        )}
      </form.Field>
      <form.Field name="enabled">
        {(field) => (
          <Switch
            className="switch"
            isSelected={field.state.value}
            onChange={field.handleChange}
            isDisabled={pending}
          >
            <span>Run on this schedule</span>
            <span className="switch-track" aria-hidden="true" />
          </Switch>
        )}
      </form.Field>
      <form.Field name="reuseChat">
        {(field) => (
          <RunsField value={field.state.value} onChange={field.handleChange} isDisabled={pending} />
        )}
      </form.Field>
      <form.Field name="discord">
        {(field) => (
          <DiscordField
            target={field.state.value}
            onChange={field.handleChange}
            isDisabled={pending}
          />
        )}
      </form.Field>
      <form.Field name="sandboxed">
        {(field) => (
          <>
            <Switch
              className="switch"
              isSelected={field.state.value}
              onChange={field.handleChange}
              isDisabled={pending}
            >
              <span>Run in a sandbox</span>
              <span className="switch-track" aria-hidden="true" />
            </Switch>
            {field.state.value && (
              <p className="cron-hint">
                It can use the web and your files, but can&apos;t sign in as you: no pushing, pull
                requests, SSH or publishing. Leave it off for a job that needs those.
              </p>
            )}
            {field.state.value && <SandboxHint />}
          </>
        )}
      </form.Field>
      <form.Field name="keepFinishedRuns">
        {(field) => (
          <Switch
            className="switch"
            isSelected={field.state.value}
            onChange={field.handleChange}
            isDisabled={pending}
          >
            <span>Keep finished runs visible</span>
            <span className="switch-track" aria-hidden="true" />
          </Switch>
        )}
      </form.Field>
      <UpcomingRuns draft={draft} />
    </aside>
  );
};

export const CronEditor: FC<CronEditorProps> = ({ cron, template, onClose }) => {
  const draft = useCronForm(cron, template, onClose);
  const context = cron?.context ?? template?.context;
  const saveLabel = context ? 'Save schedule' : 'Save cron';

  return (
    <FormModal
      title={
        context ? (cron ? 'Edit schedule' : 'Schedule an agent') : cron ? 'Edit cron' : 'New cron'
      }
      className="cron-editor"
      form={draft.form}
      pending={draft.pending}
      canSave={draft.canSave}
      saveLabel={saveLabel}
      error={draft.error}
      footer={cron && <DeleteCron cron={cron} isDisabled={draft.pending} onDeleted={onClose} />}
      onClose={onClose}
    >
      <div className="cron-editor-content">
        {context && <CronContext context={context} />}
        <CronFields draft={draft} saveLabel={saveLabel} />
      </div>
      <CronSchedulePanel draft={draft} />
    </FormModal>
  );
};
