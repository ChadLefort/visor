import type { Run } from '@visor/shared/workflow/orchestration';
import { NO_LATER_STAGE } from '@visor/shared/workflow/runs';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { FastForward } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';

import { ChoiceChip } from './LineChoices';
import { useCarryOnRun } from './split-api';

type CarryOnDialogProps = {
  orchestrator: string;
  run?: Run;
  onClose: () => void;
};

export const CarryOnDialog: FC<CarryOnDialogProps> = ({ orchestrator, run, onClose }) => {
  const carry = useCarryOnRun(orchestrator);
  const [chosen, setChosen] = useState<string>();
  const later = run?.carryOn ?? [];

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
            choices={later}
            value={stage ?? ''}
            onChange={setChosen}
          />
        </div>
      ) : (
        <p className="run-dialog-label">{NO_LATER_STAGE}</p>
      )}
    </ConfirmDialog>
  );
};
