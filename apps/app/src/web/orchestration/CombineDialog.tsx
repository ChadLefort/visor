import { defaultStopsAfter } from '@visor/shared/workflow/orchestration';
import type { Run } from '@visor/shared/workflow/orchestration';
import { enabledStages } from '@visor/shared/workflow/workflow-config';
import { Checkbox } from '@visor/ui/controls/Checkbox';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { Flag } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { CheckboxGroup, Label } from 'react-aria-components';

import { ChoiceChip } from './LineChoices';
import { useRunWorkflows } from './run-workflows';
import { useCombineRuns } from './split-api';

type CombineDialogProps = {
  orchestrator: string;
  runs?: readonly Run[];
  onClose: () => void;
};

type StopChoiceProps = { project?: string; value?: string; onChange: (stage: string) => void };

const StopChoice: FC<StopChoiceProps> = ({ project, value, onChange }) => {
  const workflows = useRunWorkflows();

  if (!workflows) return null;

  const workflow = workflows.of(workflows.projectWorkflow(project));

  return (
    <div className="run-dialog-field">
      <span className="run-dialog-label">Stops after</span>
      <ChoiceChip
        label="Stops after"
        icon={<Flag size={14} aria-hidden="true" />}
        choices={enabledStages(workflow).map(({ id, name }) => ({ id, name }))}
        value={value ?? defaultStopsAfter(workflow) ?? ''}
        onChange={onChange}
      />
    </div>
  );
};

export const CombineDialog: FC<CombineDialogProps> = ({ orchestrator, runs, onClose }) => {
  const combine = useCombineRuns(orchestrator);
  const [unticked, setUnticked] = useState<readonly string[]>([]);
  const [stopsAfter, setStopsAfter] = useState<string>();
  const ticked = (runs ?? []).filter((run) => !unticked.includes(run.key)).map((run) => run.key);

  const close = () => {
    setUnticked([]);
    setStopsAfter(undefined);
    onClose();
  };

  return (
    <ConfirmDialog
      isOpen={Boolean(runs)}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title="Combine into one stack"
      confirmLabel="Combine"
      pendingLabel="Combining…"
      action={combine}
      tone="primary"
      confirmDisabled={ticked.length < 2}
      onConfirm={() =>
        combine.mutate(
          { runs: ticked, ...(stopsAfter ? { stopsAfter } : {}) },
          { onSuccess: close },
        )
      }
    >
      <CheckboxGroup
        className="run-dialog-field"
        value={ticked}
        onChange={(keys) =>
          setUnticked((runs ?? []).map((run) => run.key).filter((key) => !keys.includes(key)))
        }
      >
        <Label className="run-dialog-label">Branches to stack, in this order</Label>
        {runs?.map((run) => (
          <Checkbox key={run.key} value={run.key}>
            <span>
              {run.title} <span className="mono">{run.branch}</span>
            </span>
          </Checkbox>
        ))}
      </CheckboxGroup>
      <StopChoice project={runs?.[0]?.project} value={stopsAfter} onChange={setStopsAfter} />
    </ConfirmDialog>
  );
};
