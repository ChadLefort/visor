import { cronRunLabel } from '@visor/shared/crons/crons';
import type { Cron, CronRun } from '@visor/shared/crons/crons';
import { displayTime } from '@visor/shared/time/display-time';
import { plainText } from '@visor/shared/transcript/plain-text';
import { Switch } from '@visor/ui/controls/Switch';
import { LoadingRing } from '@visor/ui/feedback/LoadingRing';
import { Pencil, Play } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useSelectedTicket } from '~/web/router/workspace-state';

import { cronMarks, whenWords } from './cron-words';
import { DeleteCron } from './DeleteCron';
import { useCronEnabled, useRunCron } from './hooks';
import { nextLabel } from './next-run';

type RunRowProps = { run: CronRun };

const RunRow: FC<RunRowProps> = ({ run }) => {
  const [, select] = useSelectedTicket();
  const { chat } = run;

  return (
    <li className="cron-run" data-status={run.status}>
      <span className="cron-run-status">{cronRunLabel(run)}</span>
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

const CronMeta: FC<{ cron: Cron }> = ({ cron }) => (
  <p className="cron-card-meta">
    <span>{whenWords(cron)}</span>
    <span>{nextLabel(cron)}</span>
    {cronMarks(cron).map(({ Icon, text }) => (
      <span key={text} className="cron-card-project">
        <Icon size={15} aria-hidden="true" />
        {text}
      </span>
    ))}
  </p>
);

type CronCardProps = { cron: Cron; onEdit: () => void; onDeleted?: () => void };

export const CronCard: FC<CronCardProps> = ({ cron: reported, onEdit, onDeleted }) => {
  const { cron, setEnabled } = useCronEnabled(reported);
  const { run, starting } = useRunCron(cron);

  return (
    <li className="cron-card card" data-enabled={cron.enabled || undefined}>
      <header className="cron-card-header">
        <div className="cron-card-title">
          <h3>{cron.name}</h3>
          <CronMeta cron={cron} />
        </div>
        <Switch
          aria-label={`Run ${cron.name} on schedule`}
          isSelected={cron.enabled}
          onChange={setEnabled}
        />
      </header>
      <p className="cron-card-preview">{plainText(cron.prompt)}</p>
      <footer className="cron-card-footer">
        <CronRuns runs={cron.runs} />
        <div className="cron-card-actions">
          <Button
            className="button button-quiet"
            aria-label={starting ? `Starting ${cron.name}` : `Run ${cron.name} now`}
            isDisabled={starting}
            onPress={run}
          >
            {starting ? <LoadingRing size={16} /> : <Play size={16} />}
            {starting ? 'Starting…' : 'Run now'}
          </Button>
          <Button
            className="button button-quiet"
            aria-label={`Edit ${cron.name}`}
            onPress={onEdit}
            isDisabled={starting}
          >
            <Pencil size={16} />
            Edit
          </Button>
          <DeleteCron cron={cron} isDisabled={starting} onDeleted={onDeleted} />
        </div>
      </footer>
    </li>
  );
};
