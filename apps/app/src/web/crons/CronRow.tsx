import { BOT_MARK_LABELS, cronRunMark } from '@visor/shared/bot/overview';
import { cronRunLabel } from '@visor/shared/crons/crons';
import type { Cron, CronRun } from '@visor/shared/crons/crons';
import { displayTime } from '@visor/shared/time/display-time';
import { plainText } from '@visor/shared/transcript/plain-text';
import { Switch } from '@visor/ui/controls/Switch';
import { LoadingRing } from '@visor/ui/feedback/LoadingRing';
import { Pencil, Play, Rows3, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { MoreMenu } from '~/web/shared/MoreMenu';
import { useNow } from '~/web/shared/useNow';

import { cronMarks, whenWords } from './cron-words';
import { DeleteCronDialog } from './DeleteCron';
import { useCronEnabled, useRunCron } from './hooks';
import { nextTime, runTime } from './next-run';

import '~/web/bot/assets/day-timeline.css';

const SHOWN_RUNS = 7;

const CronMarks: FC<{ cron: Cron }> = ({ cron }) =>
  cronMarks(cron).map(({ Icon, text }) => (
    <span key={text} title={text}>
      <Icon size={14} aria-hidden="true" />
      <span className="sr-only">{text}</span>
    </span>
  ));

const runsSummary = (runs: readonly CronRun[]) => {
  const labels = runs.map((run) => cronRunLabel(run).toLowerCase());

  return [...new Set(labels)]
    .map((label) => `${label} ${labels.filter((each) => each === label).length}`)
    .join(', ');
};

const LastRuns: FC<{ runs: readonly CronRun[] }> = ({ runs }) => {
  const now = useNow();
  const shown = runs.slice(0, SHOWN_RUNS);
  const [last] = shown;

  if (!last) return <span className="cron-row-quiet">No runs yet</span>;

  return (
    <>
      <span
        className="cron-row-blocks"
        role="img"
        aria-label={`Last ${shown.length === 1 ? 'run' : `${shown.length} runs`}: ${runsSummary(shown)}`}
      >
        {shown.toReversed().map((run) => (
          <span
            key={`${run.at}:${run.chat ?? run.status}`}
            className="day-swatch"
            data-state={cronRunMark(run)}
            title={`${displayTime(run.at)}: ${run.error ?? cronRunLabel(run)}`}
          />
        ))}
      </span>
      <time className="cron-row-quiet" dateTime={last.at}>
        {runTime(last.at, now)}
      </time>
    </>
  );
};

type CronRowShellProps = {
  name: ReactNode;
  prompt: string;
  enabled: boolean;
  toggle: ReactNode;
  when: string;
  next: string;
  runs?: ReactNode;
  actions: ReactNode;
};

export const CronRowShell: FC<CronRowShellProps> = ({
  name,
  prompt,
  enabled,
  toggle,
  when,
  next,
  runs,
  actions,
}) => (
  <li className="cron-row" data-enabled={enabled || undefined}>
    <span className="cron-row-toggle">{toggle}</span>
    <div className="cron-row-about">
      <h3>{name}</h3>
      <p>{plainText(prompt)}</p>
    </div>
    <span className="cron-row-when">{when}</span>
    <span className="cron-row-next">{next}</span>
    <div className="cron-row-runs">{runs}</div>
    <div className="cron-row-actions">{actions}</div>
  </li>
);

type CronRowProps = { cron: Cron; onEdit: () => void; onDetails: () => void };

export const CronRow: FC<CronRowProps> = ({ cron: reported, onEdit, onDetails }) => {
  const now = useNow();
  const [deleting, setDeleting] = useState(false);
  const { cron, setEnabled } = useCronEnabled(reported);
  const { run, starting } = useRunCron(cron);
  const { name } = cron;

  return (
    <CronRowShell
      name={
        <>
          <Button className="cron-row-name" onPress={onDetails}>
            {name}
          </Button>
          <CronMarks cron={cron} />
        </>
      }
      prompt={cron.prompt}
      enabled={cron.enabled}
      toggle={
        <Switch
          aria-label={`Run ${name} on schedule`}
          isSelected={cron.enabled}
          onChange={setEnabled}
        />
      }
      when={whenWords(cron)}
      next={nextTime(cron, now)}
      runs={<LastRuns runs={cron.runs} />}
      actions={
        <>
          <Button
            className="icon-button"
            aria-label={starting ? `Starting ${name}` : `Run ${name} now`}
            isDisabled={starting}
            onPress={run}
          >
            {starting ? <LoadingRing size={17} /> : <Play size={17} aria-hidden="true" />}
          </Button>
          <MoreMenu
            label={`More for ${name}`}
            title={name}
            className="icon-button"
            sections={[
              [
                { id: 'edit', label: 'Edit', icon: Pencil, onAction: onEdit },
                { id: 'details', label: 'Runs and details', icon: Rows3, onAction: onDetails },
              ],
              [
                {
                  id: 'delete',
                  label: 'Delete',
                  icon: Trash2,
                  tone: 'danger',
                  onAction: () => setDeleting(true),
                },
              ],
            ]}
          />
          <DeleteCronDialog cron={cron} isOpen={deleting} onOpenChange={setDeleting} />
        </>
      }
    />
  );
};

export const CronRunsLegend: FC = () => (
  <ul className="day-legend" aria-hidden="true">
    {(['done', 'missed', 'failed'] as const).map((state) => (
      <li key={state}>
        <span className="day-swatch" data-state={state} />
        {state === 'done' ? 'Ran' : BOT_MARK_LABELS[state]}
      </li>
    ))}
  </ul>
);
