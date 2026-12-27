import { parseTime } from '@internationalized/date';
import { useForm, useSelector } from '@tanstack/react-form';
import { Link } from '@tanstack/react-router';
import { BEAT_MARKS, HEARTBEAT_ROW } from '@visor/shared/bot/overview';
import { EVERY_DAY } from '@visor/shared/crons/crons';
import {
  HEARTBEAT_DEFAULTS,
  HEARTBEAT_EVERY,
  HEARTBEAT_OUTCOME_LABELS,
  HEARTBEAT_QUIET,
  HEARTBEAT_SOURCE_LABELS,
  HEARTBEAT_SOURCES,
  heartbeatNever,
  MAX_HEARTBEAT_INSTRUCTIONS,
  MAX_HEARTBEAT_WINDOWS,
} from '@visor/shared/crons/heartbeat';
import type {
  HeartbeatSettings,
  HeartbeatView,
  HeartbeatWindow,
} from '@visor/shared/crons/heartbeat';
import { localTimeZone } from '@visor/shared/time/time-zone';
import { errorText } from '@visor/ui/api';
import { IconButton } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Bone, range, skeleton } from '@visor/ui/feedback/Skeleton';
import { toast } from '@visor/ui/toasts/toast';
import { Check, ChevronDown, Plus, X } from 'lucide-react';
import { useState } from 'react';
import type { FC, Key, ReactNode } from 'react';
import {
  Button,
  DateInput,
  DateSegment,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  SwitchButton,
  SwitchField,
  TimeField,
  ToggleButton,
  ToggleButtonGroup,
} from 'react-aria-components';

import { ModelField, ModelFieldSkeleton } from '~/web/runs/model/ModelField';
import { DayPicker } from '~/web/shared/DayPicker';
import type { EditorSave } from '~/web/shared/markdown-editor/editor-save';
import { LazyMarkdownEditor } from '~/web/shared/markdown-editor/LazyMarkdownEditor';
import { useRememberedHeights, useRememberHeights } from '~/web/shared/remembered-heights';

import { EditorSkeleton } from './EditorSkeleton';
import { useCheckHeartbeat, useHeartbeat, useSaveHeartbeat } from './heartbeat-hooks';
import { DayLegend, DayTimeline } from './overview/DayTimeline';
import { useBotOverview } from './overview/overview-hooks';
import { useKeptKey } from './useKeptKey';

const SOURCES = HEARTBEAT_SOURCES.map((id) => ({ id, label: HEARTBEAT_SOURCE_LABELS[id] }));

const NOTICED_SHOWN = 2;

const minutes = (value: number) => (value < 60 ? `${value} min` : `${value / 60} hr`);

type Actions = {
  save: ReturnType<typeof useSaveHeartbeat>;
  check: ReturnType<typeof useCheckHeartbeat>;
};

type RowProps = { label: string; children: ReactNode };

const Row: FC<RowProps> = ({ label, children }) => (
  <div className="heartbeat-row" role="group" aria-label={label}>
    <span aria-hidden="true">{label}</span>
    <div>{children}</div>
  </div>
);

type ChoiceProps<T extends number> = {
  label: string;
  value: T;
  options: readonly T[];
  say: (length: string) => string;
  onChange: (value: T) => void;
  disabled: boolean;
};

const Choice = <T extends number>({
  label,
  value,
  options,
  say,
  onChange,
  disabled,
}: ChoiceProps<T>) => (
  <Select
    aria-label={label}
    value={String(value)}
    onChange={(key: Key | null) => {
      const chosen = options.find((option) => String(option) === key);

      if (chosen !== undefined) onChange(chosen);
    }}
    isDisabled={disabled}
  >
    <Button className="filter-chip heartbeat-chip">
      <SelectValue />
      <ChevronDown size={14} aria-hidden="true" />
    </Button>
    <Popover className="popover">
      <ListBox>
        {options.map((option) => (
          <ListBoxItem key={option} id={String(option)}>
            {say(minutes(option))}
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

const Hours: FC<FieldsProps> = ({ draft, form, disabled }) => {
  const { windows } = draft;

  return (
    <div className="heartbeat-windows">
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
            form.setFieldValue('windows', [...windows, { ...HEARTBEAT_DEFAULTS.window }])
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
  <>
    <DayPicker
      days={fields.draft.days ?? EVERY_DAY}
      onChange={(days) => fields.form.setFieldValue('days', days)}
      isDisabled={fields.disabled}
    />
    <Row label="Between">
      <Hours {...fields} />
      <p className="bot-muted">
        {heartbeatNever(fields.draft)
          ? `With no ${fields.draft.windows.length ? 'days' : 'hours'}, it never checks.`
          : `In ${fields.draft.timeZone.replaceAll('_', ' ')} time.`}
      </p>
    </Row>
    <Row label="Checks">
      <Choice
        label="Check every"
        value={fields.draft.everyMinutes}
        options={HEARTBEAT_EVERY}
        say={(length) => `Every ${length}`}
        onChange={(everyMinutes) => fields.form.setFieldValue('everyMinutes', everyMinutes)}
        disabled={fields.disabled}
      />
    </Row>
    <Row label="Messages">
      <Choice
        label="At most one message every"
        value={fields.draft.quietMinutes}
        options={HEARTBEAT_QUIET}
        say={(length) => `At most one every ${length}`}
        onChange={(quietMinutes) => fields.form.setFieldValue('quietMinutes', quietMinutes)}
        disabled={fields.disabled}
      />
    </Row>
  </>
);

const Watching: FC<FieldsProps> = ({ draft, form, disabled }) => (
  <Row label="Watches">
    <ToggleButtonGroup
      className="filter-chips"
      aria-label="What it watches"
      selectionMode="multiple"
      selectedKeys={draft.sources}
      onSelectionChange={(keys) =>
        form.setFieldValue(
          'sources',
          HEARTBEAT_SOURCES.filter((source) => keys.has(source)),
        )
      }
      isDisabled={disabled}
    >
      {SOURCES.map(({ id, label }) => (
        <ToggleButton key={id} id={id} className="filter-chip">
          {draft.sources.includes(id) && <Check size={14} aria-hidden="true" />}
          {label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  </Row>
);

const Model: FC<FieldsProps> = ({ draft, form, disabled }) => (
  <ModelField
    value={draft.model ?? null}
    fast={draft.fast}
    onChange={(model) => form.setFieldValue('model', model ?? undefined)}
    onFastChange={(fast) => form.setFieldValue('fast', fast)}
    disabled={disabled}
    purpose="For heartbeat checks"
    chosen=""
    fallback=""
  />
);

const TODAY_HEIGHT = 'bot:heartbeat-today';

const TodayBone: FC = () => {
  const [height] = useRememberedHeights(TODAY_HEIGHT) ?? [];

  return height ? <Bone height={height} className="bone-box" /> : null;
};

const Today: FC = () => {
  const overview = useBotOverview();
  const day = overview.data?.day;
  const rows = day?.rows.filter(({ id }) => id === HEARTBEAT_ROW);

  if (overview.isPending) return <TodayBone />;

  if (!day || !rows?.length) return null;

  const beats = { ...day, rows };

  return (
    <div className="heartbeat-today">
      <DayTimeline day={beats} named={false} />
      <DayLegend day={beats} />
    </div>
  );
};

type StatusProps = Actions & { draft: HeartbeatSettings; saved: HeartbeatView; dirty: boolean };

const Status: FC<StatusProps> = ({ save, check, draft, saved, dirty }) => {
  const busy = save.isPending || check.isPending;

  return (
    <div className="bot-card">
      <div className="heartbeat-status">
        <SwitchField
          isSelected={saved.settings.enabled}
          onChange={(enabled) =>
            save.mutate(
              { ...draft, enabled, timeZone: localTimeZone() },
              {
                onError: (error) =>
                  toast.error(`Couldn't turn ${enabled ? 'on' : 'off'} heartbeat messages`, {
                    error,
                  }),
              },
            )
          }
          isDisabled={busy}
        >
          <SwitchButton className="switch heartbeat-on">
            <span className="switch-track" aria-hidden="true" />
            <span className="heartbeat-on-label">
              <strong>Message me on Discord</strong>
              <span role="status">{check.isSuccess ? 'Checking now…' : saved.status}</span>
            </span>
          </SwitchButton>
        </SwitchField>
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
      <Today />
    </div>
  );
};

type SaveOptions = Actions & {
  draft: HeartbeatSettings;
  dirty: boolean;
  onSaved: (next: HeartbeatView) => void;
};

const heartbeatSave = ({ save, check, draft, dirty, onSaved }: SaveOptions): EditorSave => ({
  run: () =>
    save.mutate(
      { ...draft, timeZone: localTimeZone() },
      {
        onSuccess: onSaved,
        onError: (error) => toast.error("Couldn't save the heartbeat", { error }),
      },
    ),
  pending: save.isPending,
  canSave: dirty && !save.isPending && !check.isPending,
  status: save.isSuccess && !dirty ? 'Saved' : undefined,
});

type FooterProps = { saving: EditorSave; dirty: boolean; busy: boolean; reset: () => void };

const EditorFooter: FC<FooterProps> = ({ saving, dirty, busy, reset }) => (
  <footer className="bot-card-footer">
    <span className="bot-saved" role="status">
      {saving.status}
    </span>
    <Button className="button button-quiet" isDisabled={!dirty || busy} onPress={reset}>
      Discard
    </Button>
    <Button className="button button-primary" isDisabled={!saving.canSave} onPress={saving.run}>
      {saving.pending ? 'Saving...' : 'Save'}
    </Button>
  </footer>
);

type EditorProps = Actions & {
  saved: HeartbeatView;
  defaultPreview: boolean;
  onSaved: (revision: number) => void;
};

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

  const saving = heartbeatSave({
    save,
    check,
    draft,
    dirty,
    onSaved: (next) => {
      form.reset(next.settings);
      onSaved(next.revision);
    },
  });

  return (
    <>
      <Status save={save} check={check} draft={draft} saved={saved} dirty={dirty} />
      <div className="heartbeat-columns">
        <div className="bot-card">
          <div className="heartbeat-settings">
            <When {...fields} />
            <Watching {...fields} />
            <Model {...fields} />
            <section className="heartbeat-notes" aria-label="HEARTBEAT.md">
              <LazyMarkdownEditor
                label="HEARTBEAT.md"
                value={draft.instructions}
                onChange={(instructions) => form.setFieldValue('instructions', instructions)}
                isDisabled={busy}
                maxLength={MAX_HEARTBEAT_INSTRUCTIONS}
                placeholder="What's worth a message, and what isn't."
                defaultPreview={defaultPreview}
                save={saving}
              />
            </section>
          </div>
          <EditorFooter saving={saving} dirty={dirty} busy={busy} reset={() => form.reset()} />
        </div>
        <RecentChecks beats={saved.beats} />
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

const RecentChecks: FC<Pick<HeartbeatView, 'beats'>> = ({ beats }) => {
  return (
    <section className="bot-card heartbeat-beats" aria-label="Recent checks">
      <header>
        <h2>Recent checks</h2>
      </header>
      {!beats.length && <p className="bot-muted">None yet.</p>}
      <ul hidden={!beats.length}>
        {beats.map((beat) => (
          <li key={beat.at} className="heartbeat-beat">
            <span className="day-swatch" data-state={BEAT_MARKS[beat.outcome]} aria-hidden="true" />
            <div className="heartbeat-beat-body">
              <strong>{HEARTBEAT_OUTCOME_LABELS[beat.outcome]}</strong>
              <time dateTime={beat.at}>{beat.when}</time>
              {beat.error && <span className="heartbeat-beat-error">{beat.error}</span>}
              {beat.noticed && <Noticed items={beat.noticed} />}
              {beat.chat && (
                <Link to="/chat/$key" params={{ key: beat.chat }}>
                  Open chat
                </Link>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};

const ROW_BONES = [
  { label: 'Checks', widths: [130] },
  { label: 'Messages', widths: [190] },
  { label: 'Watches', widths: [96, 128, 150, 104] },
];

const RowBones: FC = () => (
  <>
    <div className="field">
      <span className="field-label">Days</span>
      <div className="day-picker">
        {range(7).map((day) => (
          <Bone key={day} height={34} className="bone-box" />
        ))}
      </div>
    </div>
    <div className="heartbeat-row">
      <span>Between</span>
      <div>
        <div className="heartbeat-windows">
          {[205, 195].map((width) => (
            <span key={width} className="heartbeat-window">
              <span className="date-input">
                <Bone width={width} />
              </span>
            </span>
          ))}
          <Bone width={122} height="var(--control-height)" className="bone-box" />
        </div>
        <p className="bot-muted">
          <Bone width={120} />
        </p>
      </div>
    </div>
    {ROW_BONES.map(({ label, widths }) => (
      <div key={label} className="heartbeat-row">
        <span>{label}</span>
        <div>
          {widths.map((width) => (
            <Bone key={width} width={width} height={34} className="bone-box" />
          ))}
        </div>
      </div>
    ))}
  </>
);

const HeartbeatSkeleton: FC = () => (
  <>
    <div className="bot-card" {...skeleton('Loading the heartbeat')}>
      <div className="heartbeat-status">
        <span className="switch heartbeat-on">
          <Bone width={36} height={20} />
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
      <TodayBone />
    </div>
    <div className="heartbeat-columns" aria-hidden="true" data-skeleton>
      <div className="bot-card">
        <div className="heartbeat-settings">
          <RowBones />
          <ModelFieldSkeleton fast />
          <section className="heartbeat-notes">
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
      <section className="bot-card heartbeat-beats">
        <header>
          <h2>Recent checks</h2>
        </header>
        <p className="bot-muted">
          <Bone width={90} />
        </p>
      </section>
    </div>
  </>
);

export const HeartbeatPanel: FC = () => {
  const heartbeat = useHeartbeat();
  const save = useSaveHeartbeat();
  const check = useCheckHeartbeat();
  const [opened, setOpened] = useState<number>();
  const { key, keep } = useKeptKey(heartbeat.data?.revision);

  if (heartbeat.data && opened === undefined) setOpened(heartbeat.data.revision);

  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const loaded = Boolean(useBotOverview().data && heartbeat.data);

  useRememberHeights(TODAY_HEIGHT, loaded ? panel : null, { items: '.heartbeat-today' });

  return (
    <section ref={setPanel} className="bot-panel" aria-label="Heartbeat">
      {heartbeat.error && <ErrorNotice>{errorText(heartbeat.error)}</ErrorNotice>}
      {heartbeat.isPending && <HeartbeatSkeleton />}
      {heartbeat.data && (
        <>
          <HeartbeatEditor
            key={key}
            saved={heartbeat.data}
            onSaved={keep}
            save={save}
            check={check}
            defaultPreview={
              save.isIdle &&
              heartbeat.data.revision === opened &&
              Boolean(heartbeat.data.settings.instructions.trim())
            }
          />
        </>
      )}
    </section>
  );
};
