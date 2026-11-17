import {
  type ApplyCouncil,
  COUNCIL_CHOICES,
  type CouncilMember,
  type CouncilRun,
} from '@visor/shared/council';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { toast } from '@visor/ui/toast';
import { GitCompare } from 'lucide-react';
import { type FC, useState } from 'react';
import { Label, Radio, RadioGroup } from 'react-aria-components';

import { ChoiceChip } from '@/web/orchestration/LineChoices';
import { Markdown } from '@/web/shared/markdown/Markdown';

import { useApplyCouncil } from './council-api';
import { changedWorkers, landedWords, memberTitle } from './council-run';
import { CouncilDiff } from './CouncilDiff';
import { ReviewTabs } from './ReviewTabs';
import './assets/council.css';

const STATE_WORDS: Record<CouncilMember['state'], string> = {
  waiting: 'Waiting',
  running: 'Working',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
};

// The model's own id, as Pi labels a worker; the Council panel shows its full name.
const modelName = ({ model, agentName }: CouncilMember) =>
  model?.split('/').pop() ?? agentName ?? 'General helper';

type WorkersTableProps = { workers: readonly CouncilMember[] };

// A column per worker: its model, what it changed, and how it ended.
const WorkersTable: FC<WorkersTableProps> = ({ workers }) => (
  <div className="council-compare-scroll">
    <table className="council-compare-table">
      <thead>
        <tr>
          <th scope="col">Worker</th>
          {workers.map((worker) => (
            <th key={worker.number} scope="col">
              {memberTitle(worker)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">Model</th>
          {workers.map((worker) => (
            <td key={worker.number}>
              <span className="agent-model">{modelName(worker)}</span>
            </td>
          ))}
        </tr>
        <tr>
          <th scope="row">Changes</th>
          {workers.map((worker) => (
            <td key={worker.number}>{worker.diff ? <CouncilDiff diff={worker.diff} /> : 'None'}</td>
          ))}
        </tr>
        <tr>
          <th scope="row">State</th>
          {workers.map((worker) => (
            <td key={worker.number} data-error={worker.error ? true : undefined}>
              {worker.error ?? STATE_WORDS[worker.state]}
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  </div>
);

type PickProps = { ticketKey: string; run: CouncilRun; branch: string };

// The owner's pick of what lands while the run waits for one, with why the last pick didn't.
const Pick: FC<PickProps> = ({ ticketKey, run, branch }) => {
  const apply = useApplyCouncil(ticketKey);
  const workers = changedWorkers(run);
  const [choice, setChoice] = useState<ApplyCouncil['choice']>('plan');
  const [worker, setWorker] = useState(workers[0]?.number);
  const busy = apply.isPending || run.decision?.state === 'running';
  const pick: ApplyCouncil = choice === 'worker' ? { choice, worker } : { choice };

  const submit = () =>
    apply.mutate(
      { run: run.id, pick },
      { onError: (error) => toast.error(`Couldn't apply the ${run.council} council`, { error }) },
    );

  return (
    <div className="council-pick">
      {run.decision?.state === 'failed' && <ErrorNotice>{run.decision.error}</ErrorNotice>}
      <RadioGroup
        className="field"
        value={choice}
        isDisabled={busy}
        onChange={(value) => setChoice(COUNCIL_CHOICES.find((each) => each === value) ?? 'plan')}
      >
        <Label>Apply to {branch}</Label>
        <Radio className="radio-row" value="plan">
          The reviewers&apos; plan
        </Radio>
        <Radio className="radio-row" value="worker" isDisabled={!workers.length}>
          One worker as it is
        </Radio>
        <Radio className="radio-row" value="none">
          None of them
        </Radio>
      </RadioGroup>
      {choice === 'worker' && workers.length > 0 && (
        <ChoiceChip
          label="Worker to apply"
          icon={<GitCompare size={14} aria-hidden="true" />}
          choices={workers.map((member) => ({
            id: String(member.number),
            name: memberTitle(member),
          }))}
          value={String(worker)}
          onChange={(id) => setWorker(Number(id))}
        />
      )}
      <p className="council-pick-note">Manual waits here.</p>
      <Button className="button button-primary" isDisabled={busy} onPress={submit}>
        Apply
      </Button>
    </div>
  );
};

type CouncilCompareProps = {
  ticketKey: string;
  run: CouncilRun;
  /** The conversation's branch, which the picked changes land on. */
  branch?: string;
  reviews: CouncilRun['reviews'];
};

/**
 * A council that made changes, on its report: its workers side by side, the reviewers' answers,
 * and while it waits, the owner's pick of what lands. Once it landed, it says what did.
 */
export const CouncilCompare: FC<CouncilCompareProps> = ({
  ticketKey,
  run,
  branch = 'this branch',
  reviews,
}) => {
  const landed = landedWords(run, branch);

  return (
    <div className="council-compare">
      <WorkersTable workers={run.members.filter((member) => member.role === 'worker')} />
      <ReviewTabs reviews={reviews}>{(text) => <Markdown text={text} highlightCode />}</ReviewTabs>
      {run.phase === 'decide' && <Pick ticketKey={ticketKey} run={run} branch={branch} />}
      {landed && <p className="council-landed">{landed}</p>}
    </div>
  );
};
