import { parseTime } from '@internationalized/date';
import { useForm, useSelector } from '@tanstack/react-form';
import { Link } from '@tanstack/react-router';
import { EVERY_DAY } from '@visor/shared/cron-schedule';
import {
  HEARTBEAT_EVERY,
  HEARTBEAT_QUIET,
  type HeartbeatBeat,
  type HeartbeatSettings,
  type HeartbeatSource,
  type HeartbeatView,
  type HeartbeatWindow,
  MAX_HEARTBEAT_INSTRUCTIONS,
  MAX_HEARTBEAT_WINDOWS,
} from '@visor/shared/heartbeat';
import { errorText } from '@visor/ui/api';
import { Button, IconButton } from '@visor/ui/controls';
import { displayTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { Bone, range, skeleton } from '@visor/ui/Skeleton';
import { toast } from '@visor/ui/toast';
import { ChevronDown, Plus, X } from 'lucide-react';
import { type FC, type Key, type ReactNode, useState } from 'react';
import {
  DateInput,
  DateSegment,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  Switch,
  TimeField,
} from 'react-aria-components';

import { DayPicker } from '@/web/shared/DayPicker';
import type { EditorSave } from '@/web/shared/markdown-editor/editor-save';
import { LazyMarkdownEditor } from '@/web/shared/markdown-editor/LazyMarkdownEditor';
import { browserTimeZone } from '@/web/shared/time-zone';

import { EditorSkeleton } from './EditorSkeleton';
import { useCheckHeartbeat, useHeartbeat, useSaveHeartbeat } from './heartbeat-hooks';
import { VoiceModel } from './VoiceModel';

const SOURCES: { id: HeartbeatSource; label: string }[] = [
  { id: 'tickets', label: 'Tickets' },
  { id: 'pulls', label: 'Pull requests' },
  { id: 'feedback', label: 'Fix PR feedback' },
  { id: 'calendar', label: 'Calendar' },
];

const OUTCOMES: Record<HeartbeatBeat['outcome'], string> = {
  sent: 'Sent a message',
  quiet: 'Stayed quiet',
  nothing: 'Nothing new',
  held: 'Holding for later',
  failed: 'Failed',
  skipped: 'Skipped',
};

/** What a check noticed shows a couple of lines, and how many more. */
const NOTICED_SHOWN = 2;

const minutes = (value: number) => (value < 60 ? `${value} min` : `${value / 60} hr`);

/** Kept above the editor, which starts over with each new revision, so their status outlasts it. */
type Actions = {
  save: ReturnType<typeof useSaveHeartbeat>;
  check: ReturnType<typeof useCheckHeartbeat>;
};

type ChoiceProps<T extends number> = {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (value: T) => void;
  disabled: boolean;
};

const Choice = <T extends number>({
  label,
  value,
  options,
  onChange,
  disabled,
}: ChoiceProps<T>) => (
  <Select
    className="field"
    value={String(value)}
    onChange={(key: Key | null) => {
      const chosen = options.find((option) => String(option) === key);

      if (chosen !== undefined) onChange(chosen);
    }}
    isDisabled={disabled}
    data-setting-field
  >
    <Label>{label}</Label>
    <Button className="select-trigger">
      <SelectValue />
      <ChevronDown size={16} aria-hidden="true" />
    </Button>
    <Popover className="popover">
      <ListBox>
        {options.map((option) => (
          <ListBoxItem key={option} id={String(option)}>
            {minutes(option)}
          </ListBoxItem>
        ))}
      </ListBox>
    </Popover>
  </Select>
);

type TimeProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
};

const Time: FC<TimeProps> = ({ label, value, onChange, disabled }) => (
  <TimeField
    aria-label={label}
    value={parseTime(value)}
    onChange={(time) => time && onChange(time.toString().slice(0, 5))}
    granularity="minute"
    isDisabled={disabled}
  >
    <DateInput className="date-input">
      {(segment) => <DateSegment className="date-segment" segment={segment} />}
    </DateInput>
  </TimeField>
);

type HoursRowProps = {
  index: number;
  window: HeartbeatWindow;
  onChange: (window: HeartbeatWindow) => void;
  onRemove: () => void;
  disabled: boolean;
};

const HoursRow: FC<HoursRowProps> = ({ index, window, onChange, onRemove, disabled }) => (
  <div className="heartbeat-window">
    <Time
      label={`From, hours ${index + 1}`}
      value={window.start}
      onChange={(start) => onChange({ ...window, start })}
      disabled={disabled}
    />
    <span aria-hidden="true">to</span>
    <Time
      label={`Until, hours ${index + 1}`}
      value={window.end}
      onChange={(end) => onChange({ ...window, end })}
      disabled={disabled}
    />
    <IconButton label={`Remove hours ${index + 1}`} onPress={onRemove} isDisabled={disabled}>
      <X size={15} />
    </IconButton>
  </div>
);

type FieldsProps = { draft: HeartbeatSettings; form: HeartbeatForm; disabled: boolean };

/** A titled stretch of the form; left untitled where its fields already name it. */
const Section: FC<{ title?: string; aside?: string; children: ReactNode }> = ({
  title,
  aside,
  children,
}) => (
  <section className="heartbeat-section">
    {title && (
      <h3>
        {title}
        {aside && <span>{aside}</span>}
      </h3>
    )}
    {children}
  </section>
);

const Hours: FC<FieldsProps> = ({ draft, form, disabled }) => {
  const { windows } = draft;

  return (
    <div className="heartbeat-windows" role="group" aria-label="Hours it may message">
      {windows.map((window, index) => (
        <HoursRow
          // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Windows have no id and the rows are fully controlled, so the position is the identity.
          key={index}
          index={index}
          window={window}
          onChange={(next) =>
            form.setFieldValue(
              'windows',
              windows.map((item, at) => (at === index ? next : item)),
            )
          }
          onRemove={() =>
            form.setFieldValue(
              'windows',
              windows.filter((_, at) => at !== index),
            )
          }
          disabled={disabled}
        />
      ))}
      {windows.length < MAX_HEARTBEAT_WINDOWS && (
        <Button
          className="button button-quiet heartbeat-add"
          onPress={() =>
            form.setFieldValue('windows', [...windows, { start: '09:00', end: '17:00' }])
          }
          isDisabled={disabled}
        >
          <Plus size={16} />
          Add hours
        </Button>
      )}
    </div>
  );
};

const When: FC<FieldsProps> = (fields) => (
  <Section title="When" aside={fields.draft.timeZone.replaceAll('_', ' ')}>
    <DayPicker
      days={fields.draft.days ?? EVERY_DAY}
      onChange={(days) => fields.form.setFieldValue('days', days)}
      isDisabled={fields.disabled}
    />
    <Hours {...fields} />
    {(!fields.draft.windows.length || fields.draft.days?.length === 0) && (
      <p className="heartbeat-never">
        With no {fields.draft.windows.length ? 'days' : 'hours'}, it never checks.
      </p>
    )}
    <div className="heartbeat-pace">
      <Choice
        label="Check every"
        value={fields.draft.everyMinutes}
        options={HEARTBEAT_EVERY}
        onChange={(everyMinutes) => fields.form.setFieldValue('everyMinutes', everyMinutes)}
        disabled={fields.disabled}
      />
      <Choice
        label="At most one message every"
        value={fields.draft.quietMinutes}
        options={HEARTBEAT_QUIET}
        onChange={(quietMinutes) => fields.form.setFieldValue('quietMinutes', quietMinutes)}
        disabled={fields.disabled}
      />
    </div>
  </Section>
);

// A switch per source, like Fast mode below it.
const Watching: FC<FieldsProps> = ({ draft, form, disabled }) => (
  <Section title="Watch">
    <div className="heartbeat-sources">
      {SOURCES.map(({ id, label }) => (
        <Switch
          key={id}
          className="switch heartbeat-source"
          isSelected={draft.sources.includes(id)}
          onChange={(on) =>
            form.setFieldValue(
              'sources',
              SOURCES.map((source) => source.id).filter((source) =>
                source === id ? on : draft.sources.includes(source),
              ),
            )
          }
          isDisabled={disabled}
          data-setting-field
        >
          <span>{label}</span>
          <span className="switch-track" aria-hidden="true" />
        </Switch>
      ))}
    </div>
  </Section>
);

// The model and thinking pickers label themselves, side by side.
const Model: FC<FieldsProps> = ({ draft, form, disabled }) => (
  <Section>
    <VoiceModel
      value={draft.model ?? null}
      fast={draft.fast}
      onChange={(model) => form.setFieldValue('model', model ?? undefined)}
      onFastChange={(fast) => form.setFieldValue('fast', fast)}
      disabled={disabled}
      purpose="For heartbeat checks"
      chosen=""
      fallback=""
    />
  </Section>
);

const status = ({ settings, nextAt, beats }: HeartbeatView) => {
  const last = beats[0];

  const lastCheck =
    last && `Last check ${displayTime(last.at)}: ${OUTCOMES[last.outcome].toLowerCase()}`;

  if (!settings.enabled) return lastCheck ?? 'Off';

  if (!settings.windows.length || settings.days?.length === 0)
    return 'On, but it never checks without hours or days';

  return (
    [nextAt && `Next check ${displayTime(nextAt)}`, lastCheck].filter(Boolean).join(' · ') || 'On'
  );
};

type StatusProps = Actions & { draft: HeartbeatSettings; saved: HeartbeatView; dirty: boolean };

// Switching it on or off saves the form as it stands, so it takes effect at once.
const Status: FC<StatusProps> = ({ save, check, draft, saved, dirty }) => {
  const busy = save.isPending || check.isPending;

  return (
    <div className="bot-card heartbeat-status">
      <Switch
        className="switch heartbeat-on"
        isSelected={saved.settings.enabled}
        onChange={(enabled) =>
          save.mutate(
            { ...draft, enabled, timeZone: browserTimeZone() },
            {
              onError: (error) =>
                toast.error(`Couldn't turn ${enabled ? 'on' : 'off'} heartbeat messages`, {
                  error,
                }),
            },
          )
        }
        isDisabled={busy}
        data-setting-field
      >
        <span className="switch-track" aria-hidden="true" />
        <span className="heartbeat-on-label" data-setting-label>
          <strong>Message me on Discord</strong>
          <span role="status">{check.isSuccess ? 'Checking now…' : status(saved)}</span>
        </span>
      </Switch>
      <Button
        className="button"
        isDisabled={busy || dirty || !saved.revision}
        onPress={() =>
          check.mutate(undefined, {
            onError: (error) => toast.error("Couldn't start a heartbeat check", { error }),
          })
        }
      >
        Check now
      </Button>
    </div>
  );
};

type FooterProps = Actions & {
  draft: HeartbeatSettings;
  reset: () => void;
  dirty: boolean;
  /** After the editor's own save, which starts the draft over from what was saved. */
  onSaved: (next: HeartbeatView) => void;
};

// Save as the footer shows it, which the instructions' editor runs and shows in focus mode too.
const heartbeatSave = ({
  save,
  check,
  draft,
  dirty,
  onSaved,
}: Omit<FooterProps, 'reset'>): EditorSave => ({
  run: () =>
    save.mutate(
      { ...draft, timeZone: browserTimeZone() },
      {
        onSuccess: onSaved,
        onError: (error) => toast.error("Couldn't save the heartbeat", { error }),
      },
    ),
  pending: save.isPending,
  canSave: dirty && !save.isPending && !check.isPending,
  status: save.isSuccess && !dirty ? 'Saved' : undefined,
});

const EditorFooter: FC<FooterProps> = ({ reset, ...props }) => {
  const busy = props.save.isPending || props.check.isPending;
  const { run, canSave, status } = heartbeatSave(props);

  return (
    <footer className="bot-card-footer">
      <span className="bot-saved" role="status">
        {status}
      </span>
      <Button className="button button-quiet" isDisabled={!props.dirty || busy} onPress={reset}>
        Discard
      </Button>
      <Button className="button button-primary" isDisabled={!canSave} onPress={run}>
        {props.save.isPending ? 'Saving...' : 'Save'}
      </Button>
    </footer>
  );
};

type EditorProps = Actions & {
  saved: HeartbeatView;
  defaultPreview: boolean;
  /** After its own save, with the revision saved. */
  onSaved: (revision: number) => void;
};

// Each setting is a field of its own, so one left out, like the model, matches one set to nothing.
const useHeartbeatForm = (saved: HeartbeatView) => {
  const form = useForm({ defaultValues: saved.settings });
  const draft = useSelector(form.store, (state) => state.values);
  const dirty = useSelector(form.store, (state) => !state.isDefaultValue);

  return { form, draft, dirty };
};

type HeartbeatForm = ReturnType<typeof useHeartbeatForm>['form'];

const HeartbeatEditor: FC<EditorProps> = ({ saved, save, check, defaultPreview, onSaved }) => {
  const { form, draft, dirty } = useHeartbeatForm(saved);
  const busy = save.isPending || check.isPending;
  const fields = { draft, form, disabled: busy };

  // The editor stays as it is, focus mode included, with the saved settings as its new start.
  const saving = {
    save,
    check,
    draft,
    dirty,
    onSaved: (next: HeartbeatView) => {
      form.reset(next.settings);
      onSaved(next.revision);
    },
  };

  return (
    <>
      <Status save={save} check={check} draft={draft} saved={saved} dirty={dirty} />
      <div className="bot-card heartbeat">
        <div className="heartbeat-settings">
          <When {...fields} />
          <Watching {...fields} />
          <Model {...fields} />
          <section className="heartbeat-section">
            <LazyMarkdownEditor
              label="HEARTBEAT.md"
              value={draft.instructions}
              onChange={(instructions) => form.setFieldValue('instructions', instructions)}
              isDisabled={busy}
              maxLength={MAX_HEARTBEAT_INSTRUCTIONS}
              placeholder="What's worth a message, and what isn't."
              defaultPreview={defaultPreview}
              save={heartbeatSave(saving)}
            />
          </section>
        </div>
        <EditorFooter {...saving} reset={() => form.reset()} />
      </div>
    </>
  );
};

const Noticed: FC<{ items: string[] }> = ({ items }) => {
  const more = items.length - NOTICED_SHOWN;

  return (
    <ul className="heartbeat-noticed">
      {items.slice(0, NOTICED_SHOWN).map((text) => (
        <li key={text}>{text}</li>
      ))}
      {more > 0 && <li>and {more} more</li>}
    </ul>
  );
};

const RecentChecks: FC<{ beats: HeartbeatBeat[] }> = ({ beats }) => {
  if (!beats.length) return null;

  return (
    <section className="bot-card heartbeat-beats" aria-labelledby="heartbeat-beats-title">
      <h3 id="heartbeat-beats-title">Recent checks</h3>
      <ul>
        {beats.map((beat) => (
          <li key={beat.at} className="heartbeat-beat" data-outcome={beat.outcome}>
            <time dateTime={beat.at}>{displayTime(beat.at)}</time>
            <div className="heartbeat-beat-body">
              <strong>{OUTCOMES[beat.outcome]}</strong>
              {beat.error && <span className="heartbeat-beat-error">{beat.error}</span>}
              {beat.noticed && <Noticed items={beat.noticed} />}
            </div>
            {beat.chat && (
              <Link to="/chat/$key" params={{ key: beat.chat }}>
                Open chat
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

const SwitchSkeleton: FC = () => <Bone width={36} height={20} />;

// The switch and Check now as they land, with the status line still to come.
const StatusSkeleton: FC = () => (
  <div className="bot-card heartbeat-status" {...skeleton('Loading the heartbeat')}>
    <span className="switch heartbeat-on">
      <SwitchSkeleton />
      <span className="heartbeat-on-label">
        <strong>Message me on Discord</strong>
        <span>
          <Bone width={160} />
        </span>
      </span>
    </span>
    <Button className="button" isDisabled>
      Check now
    </Button>
  </div>
);

const PACE = ['Check every', 'At most one message every'];

// The form's fixed labels for real, with bones where the saved days, hours and choices go.
const WhenSkeleton: FC = () => (
  <section className="heartbeat-section">
    {/* The time zone joins the title's line when it loads. */}
    <h3>When</h3>
    <div className="field">
      <span className="field-label">Days</span>
      <div className="day-picker">
        {range(7).map((day) => (
          <Bone key={day} height={34} className="bone-box" />
        ))}
      </div>
    </div>
    <div className="heartbeat-windows">
      {/* A window's own box around a bone, so it's as tall as its time fields wherever it opens. */}
      {[205, 195].map((width) => (
        <span key={width} className="heartbeat-window">
          <span className="date-input">
            <Bone width={width} />
          </span>
        </span>
      ))}
      <Bone width={122} height="var(--control-height)" className="bone-box" />
    </div>
    <div className="heartbeat-pace">
      {PACE.map((label) => (
        <div key={label} className="field">
          <span className="field-label">{label}</span>
          <Bone height="var(--control-height)" className="bone-field" />
        </div>
      ))}
    </div>
  </section>
);

const WatchSkeleton: FC = () => (
  <section className="heartbeat-section">
    <h3>Watch</h3>
    <div className="heartbeat-sources">
      {SOURCES.map(({ id, label }) => (
        <span key={id} className="switch heartbeat-source">
          <span>{label}</span>
          <SwitchSkeleton />
        </span>
      ))}
    </div>
  </section>
);

const ModelSkeleton: FC = () => (
  <section className="heartbeat-section">
    <div className="voice-model">
      <div className="voice-model-picker">
        <span className="voice-model-label">Model</span>
        <Bone height="var(--control-height)" className="bone-field" />
      </div>
      <span className="switch voice-fast">
        <span className="voice-fast-label">
          <strong>Fast mode</strong>
          <span>Answers sooner for about twice the usage, on models that have it.</span>
        </span>
        <SwitchSkeleton />
      </span>
    </div>
  </section>
);

/** The heartbeat as it lands: the status bar, then the form, HEARTBEAT.md and its footer. */
const HeartbeatSkeleton: FC = () => (
  <>
    <StatusSkeleton />
    <div className="bot-card heartbeat" aria-hidden="true" data-skeleton>
      <div className="heartbeat-settings">
        <WhenSkeleton />
        <WatchSkeleton />
        <ModelSkeleton />
        <section className="heartbeat-section">
          <EditorSkeleton label="HEARTBEAT.md" lines={6} />
        </section>
      </div>
      <footer className="bot-card-footer">
        <Button className="button button-quiet" isDisabled>
          Discard
        </Button>
        <Button className="button button-primary" isDisabled>
          Save
        </Button>
      </footer>
    </div>
  </>
);

export const HeartbeatPanel: FC = () => {
  const heartbeat = useHeartbeat();
  const save = useSaveHeartbeat();
  const check = useCheckHeartbeat();
  // The instructions the page opened with show on Preview, and empty ones on Write. After a save the
  // editor starts over on Write, so it stays where the owner was typing.
  const [opened, setOpened] = useState<number>();
  // The editor's own save keeps it as it is, focus mode included; a change from anywhere else, like
  // the switch, starts it over.
  const [kept, setKept] = useState<{ from: number; to: number }>();

  if (heartbeat.data && opened === undefined) setOpened(heartbeat.data.revision);

  const revision = heartbeat.data?.revision;
  const key = kept && revision === kept.to ? kept.from : revision;

  return (
    <section className="bot-panel" aria-labelledby="heartbeat-title">
      <header className="bot-panel-heading">
        <div>
          <h2 id="heartbeat-title">Heartbeat</h2>
          <p>
            Visor looks over your tickets, pull requests and calendar, and messages you when
            something needs you.
          </p>
        </div>
      </header>
      {heartbeat.error && <ErrorNotice>{errorText(heartbeat.error)}</ErrorNotice>}
      {heartbeat.isPending && <HeartbeatSkeleton />}
      {heartbeat.data && (
        <>
          <HeartbeatEditor
            key={key}
            saved={heartbeat.data}
            onSaved={(to) => setKept({ from: key ?? to, to })}
            save={save}
            check={check}
            defaultPreview={
              save.isIdle &&
              heartbeat.data.revision === opened &&
              Boolean(heartbeat.data.settings.instructions.trim())
            }
          />
          <RecentChecks beats={heartbeat.data.beats} />
        </>
      )}
    </section>
  );
};
