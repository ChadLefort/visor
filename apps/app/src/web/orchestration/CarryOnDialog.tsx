import { laterStages, type Run, stoppedAfter } from '@visor/shared/orchestration';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { FastForward } from 'lucide-react';
import { type FC, useState } from 'react';

import { ChoiceChip } from './LineChoices';
import { useRunWorkflows } from './run-workflows';
import { useCarryOnRun } from './split-api';

type CarryOnDialogProps = {
  orchestrator: string;
  /** The run that handed back, while the dialog is open. */
  run?: Run;
  onClose: () => void;
};

/** Takes a chat's run that handed back on to a later stage of its workflow, its last by default. */
export const CarryOnDialog: FC<CarryOnDialogProps> = ({ orchestrator, run, onClose }) => {
  const workflows = useRunWorkflows();
  const carry = useCarryOnRun(orchestrator);
  const [chosen, setChosen] = useState<string>();
  const stopped = run && stoppedAfter(run);

  const later = workflows && stopped ? laterStages(workflows.of(run?.workflow), stopped) : [];

  const stage = chosen ?? later.at(-1)?.id;

  const close = () => {
    carry.reset();
    setChosen(undefined);
    onClose();
  };

  return (
    <ConfirmDialog
      isOpen={Boolean(run)}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={`Carry on ${run?.title ?? 'the run'}`}
      confirmLabel="Carry on"
      pendingLabel="Carrying on…"
      pending={carry.isPending}
      error={carry.error}
      tone="primary"
      confirmDisabled={!stage}
      onConfirm={() => {
        if (run && stage) carry.mutate({ run: run.key, stage }, { onSuccess: close });
      }}
    >
      {later.length ? (
        <div className="run-dialog-field">
          <span className="run-dialog-label">Carry on to</span>
          <ChoiceChip
            label="Carry on to"
            icon={<FastForward size={14} aria-hidden="true" />}
            choices={later.map(({ id, name }) => ({ id, name }))}
            value={stage ?? ''}
            onChange={setChosen}
          />
        </div>
      ) : (
        <p className="run-dialog-label">It stopped after its workflow's last stage.</p>
      )}
    </ConfirmDialog>
  );
};
