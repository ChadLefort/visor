import { describeSchedule } from '@visor/shared/crons/cron-schedule';
import type { Cron, CronRun } from '@visor/shared/crons/crons';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { Button } from '@visor/ui/controls/controls';
import { displayTime } from '@visor/ui/display-time';
import { DiscordIcon } from '@visor/ui/marks/BrandIcons';
import { toast } from '@visor/ui/toasts/toast';
import { FileCode, FolderGit2, Pencil, Play, Shield } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { SwitchButton, SwitchField } from 'react-aria-components';

import { useSelectedTicket } from '~/web/router/workspace-state';
import { plainText } from '~/web/shared/plain-text';
import { browserTimeZone } from '~/web/shared/time-zone';

import { DeleteCron } from './DeleteCron';
import { useCronAction, useCronEnabled } from './hooks';
import { nextLabel } from './next-run';

const RUN_LABELS: Record<CronRun['status'], string> = {
  started: 'Started',
  skipped: 'Nothing to send',
  missed: 'Missed',
  failed: 'Failed',
};

type RunRowProps = { run: CronRun };

const RunRow: FC<RunRowProps> = ({ run }) => {
  const [, select] = useSelectedTicket();
  const { chat } = run;

  return (
    <li className="cron-run" data-status={run.status}>
      <span className="cron-run-status">
        {/* A skip with a reason, like paused automatic runs, isn't a script with nothing to say. */}
        {run.status === 'skipped' && run.error ? 'Skipped' : RUN_LABELS[run.status]}
      </span>
      <time dateTime={run.at}>{displayTime(run.at)}</time>
      {run.manual && <span className="cron-run-manual">by you</span>}
      {run.error && <span className="cron-run-error">{run.error}</span>}
      {chat && (
        <Button
          className="button button-quiet cron-run-chat"
          aria-label={`Open chat from ${displayTime(run.at)}`}
          onPress={() => select(chat)}
        >
          Open chat
        </Button>
      )}
    </li>
  );
};

const CronRuns: FC<{ runs: CronRun[] }> = ({ runs }) => {
  const [last, ...earlier] = runs;

  if (!last) return <p className="cron-runs-empty">No runs yet.</p>;

  return (
    <div className="cron-card-runs">
      <ul className="cron-runs">
        <RunRow run={last} />
      </ul>
      {earlier.length > 0 && (
        <details className="cron-history">
          <summary className="disclosure-summary">Earlier runs ({earlier.length})</summary>
          <ul className="cron-runs">
            {earlier.map((run) => (
              <RunRow run={run} key={`${run.at}:${run.chat ?? run.status}`} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
};

const CronMeta: FC<{ cron: Cron }> = ({ cron }) => {
  const zone =
    cron.timeZone === browserTimeZone() ? '' : ` (${cron.timeZone.replaceAll('_', ' ')})`;

  return (
    <p className="cron-card-meta">
      <span>
        {describeSchedule(cron.schedule)}
        {zone}
      </span>
      <span>{nextLabel(cron)}</span>
      {cron.project && (
        <span className="cron-card-project">
          <FolderGit2 size={15} aria-hidden="true" />
          {repositoryName(cron.project)}
        </span>
      )}
      {cron.script && (
        <span className="cron-card-project">
          <FileCode size={15} aria-hidden="true" />
          {cron.script}
        </span>
      )}
      {cron.discord && (
        <span className="cron-card-project">
          <DiscordIcon size={15} />
          {cron.discordDm ? 'DMs you on Discord' : 'Posts to Discord'}
        </span>
      )}
      {cron.sandboxed && (
        <span className="cron-card-project">
          <Shield size={15} aria-hidden="true" />
          Runs in a sandbox
        </span>
      )}
    </p>
  );
};

type CronSwitchProps = {
  name: string;
  isSelected: boolean;
  isDisabled?: boolean;
  onChange: (enabled: boolean) => void;
};

export const CronSwitch: FC<CronSwitchProps> = ({ name, ...props }) => (
  <SwitchField aria-label={`Run ${name} on schedule`} {...props}>
    <SwitchButton className="switch">
      <span className="switch-track" aria-hidden="true" />
    </SwitchButton>
  </SwitchField>
);

type CronCardShellProps = {
  name: string;
  enabled: boolean;
  meta: ReactNode;
  toggle: ReactNode;
  prompt: string;
  footer: ReactNode;
};

export const CronCardShell: FC<CronCardShellProps> = ({
  name,
  enabled,
  meta,
  toggle,
  prompt,
  footer,
}) => (
  <li className="cron-card card" data-enabled={enabled || undefined}>
    <header className="cron-card-header">
      <div className="cron-card-title">
        <h3>{name}</h3>
        {meta}
      </div>
      {toggle}
    </header>
    <p className="cron-card-preview">{plainText(prompt)}</p>
    <footer className="cron-card-footer">{footer}</footer>
  </li>
);

type CronCardProps = { cron: Cron; onEdit: () => void; onDeleted?: () => void };

export const CronCard: FC<CronCardProps> = ({ cron: reported, onEdit, onDeleted }) => {
  const actions = useCronAction();
  const { cron, setEnabled } = useCronEnabled(reported);

  return (
    <CronCardShell
      name={cron.name}
      enabled={cron.enabled}
      meta={<CronMeta cron={cron} />}
      prompt={cron.prompt}
      toggle={<CronSwitch name={cron.name} isSelected={cron.enabled} onChange={setEnabled} />}
      footer={
        <>
          <CronRuns runs={cron.runs} />
          <div className="cron-card-actions">
            <Button
              className="button button-quiet"
              aria-label={`Run ${cron.name} now`}
              isDisabled={actions.pending}
              onPress={() => {
                actions.mutate(
                  { action: 'run', id: cron.id },
                  { onError: (error) => toast.error(`Couldn't run ${cron.name}`, { error }) },
                );
              }}
            >
              <Play size={16} />
              Run now
            </Button>
            <Button
              className="button button-quiet"
              aria-label={`Edit ${cron.name}`}
              onPress={onEdit}
              isDisabled={actions.pending}
            >
              <Pencil size={16} />
              Edit
            </Button>
            <DeleteCron cron={cron} isDisabled={actions.pending} onDeleted={onDeleted} />
          </div>
        </>
      }
    />
  );
};
