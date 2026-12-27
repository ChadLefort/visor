import { BOT_MARK_LABELS, cronRunMark } from '@visor/shared/bot/overview';
import { describeSchedule } from '@visor/shared/crons/cron-schedule';
import { cronRunLabel } from '@visor/shared/crons/crons';
import type { Cron, CronRun } from '@visor/shared/crons/crons';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { displayTime } from '@visor/shared/time/display-time';
import { localTimeZone } from '@visor/shared/time/time-zone';
import { plainText } from '@visor/shared/transcript/plain-text';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { DiscordIcon } from '@visor/ui/marks/BrandIcons';
import { toast } from '@visor/ui/toasts/toast';
import { Ellipsis, FileCode, FolderGit2, Pencil, Play, Rows3, Shield, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Popover } from 'react-aria-components';

import { useNow } from '~/web/shared/useNow';

import { CronSwitch } from './CronSwitch';
import { DeleteCronDialog } from './DeleteCron';
import { useCronAction, useCronEnabled } from './hooks';
import { runTime } from './next-run';

import '~/web/bot/assets/day-timeline.css';

const SHOWN_RUNS = 7;

const CronMarks: FC<{ cron: Cron }> = ({ cron }) => (
  <>
    {cron.project && (
      <span title={`In ${repositoryName(cron.project)}`}>
        <FolderGit2 size={14} aria-hidden="true" />
        <span className="sr-only">In {repositoryName(cron.project)}</span>
      </span>
    )}
    {cron.script && (
      <span title={`Runs ${cron.script}`}>
        <FileCode size={14} aria-hidden="true" />
        <span className="sr-only">Runs {cron.script}</span>
      </span>
    )}
    {cron.discord && (
      <span title={cron.discordDm ? 'DMs you on Discord' : 'Posts to Discord'}>
        <DiscordIcon size={14} />
        <span className="sr-only">
          {cron.discordDm ? 'DMs you on Discord' : 'Posts to Discord'}
        </span>
      </span>
    )}
    {cron.inVm && (
      <span title={VM_WORDS.cron.note}>
        <Shield size={14} aria-hidden="true" />
        <span className="sr-only">{VM_WORDS.cron.note}</span>
      </span>
    )}
  </>
);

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

const whenWords = ({ schedule, timeZone }: Pick<Cron, 'schedule' | 'timeZone'>) => {
  const words = describeSchedule(schedule);

  return timeZone === localTimeZone() ? words : `${words} (${timeZone.replaceAll('_', ' ')})`;
};

const nextWords = (cron: Cron, now: number) => {
  if (cron.nextRunAt) return runTime(cron.nextRunAt, now);

  return cron.schedule.kind === 'once' && cron.runs.length ? 'Done' : 'Off';
};

type CronRowProps = { cron: Cron; onEdit: () => void; onDetails: () => void };

export const CronRow: FC<CronRowProps> = ({ cron: reported, onEdit, onDetails }) => {
  const actions = useCronAction();
  const now = useNow();
  const [deleting, setDeleting] = useState(false);
  const { cron, setEnabled } = useCronEnabled(reported);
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
      toggle={<CronSwitch name={name} isSelected={cron.enabled} onChange={setEnabled} />}
      when={whenWords(cron)}
      next={nextWords(cron, now)}
      runs={<LastRuns runs={cron.runs} />}
      actions={
        <>
          <Button
            className="icon-button"
            aria-label={`Run ${name} now`}
            isDisabled={actions.pending}
            onPress={() =>
              actions.mutate(
                { action: 'run', id: cron.id },
                { onError: (error) => toast.error(`Couldn't run ${name}`, { error }) },
              )
            }
          >
            <Play size={17} aria-hidden="true" />
          </Button>
          <MenuTrigger>
            <Button className="icon-button" aria-label={`More for ${name}`}>
              <Ellipsis size={17} aria-hidden="true" />
            </Button>
            <Popover className="popover" placement="bottom end">
              <Menu>
                <MenuItem onAction={onEdit}>
                  <Pencil size={16} aria-hidden="true" />
                  Edit
                </MenuItem>
                <MenuItem onAction={onDetails}>
                  <Rows3 size={16} aria-hidden="true" />
                  Runs and details
                </MenuItem>
                <MenuItem className="menu-danger" onAction={() => setDeleting(true)}>
                  <Trash2 size={16} aria-hidden="true" />
                  Delete
                </MenuItem>
              </Menu>
            </Popover>
          </MenuTrigger>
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
