import type { Run } from '@visor/shared/orchestration';
import type { Ticket } from '@visor/shared/types';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Monitor } from 'lucide-react';
import { type FC, useState } from 'react';
import { Label, Radio, RadioGroup } from 'react-aria-components';

import { InstanceTargetOption } from './InstancePicker';
import { type InstanceTarget, useInstanceTargets } from './instances';
import { useMoveRun } from './split-api';

type MoveRunDialogProps = {
  orchestrator: Pick<Ticket, 'key' | 'repository'>;
  /** The run to move, while the dialog is open. */
  run?: Run;
  onClose: () => void;
};

type TargetsProps = { run: Run; self?: string; choices: InstanceTarget[] };

// Every instance it could go to but the one it's on; this one too, for a run elsewhere.
const Targets: FC<TargetsProps> = ({ run, self, choices }) => (
  <>
    {run.instance && self && (
      <Radio className="radio-row instance-option" value={self}>
        <span className="radio-indicator" aria-hidden="true" />
        <Monitor size={16} aria-hidden="true" />
        This instance
      </Radio>
    )}
    {choices
      .filter((choice) => choice.url !== run.instance?.url)
      .map((choice) => (
        <Radio
          key={choice.url}
          className="radio-row instance-option"
          value={choice.url}
          isDisabled={!choice.pickable}
        >
          <span className="radio-indicator" aria-hidden="true" />
          <InstanceTargetOption choice={choice} />
        </Radio>
      ))}
  </>
);

/** Moves a run that works or waits to another of the owner's instances, or brings one home. */
export const MoveRunDialog: FC<MoveRunDialogProps> = ({ orchestrator, run, onClose }) => {
  const { self, choices } = useInstanceTargets(run?.project ?? orchestrator.repository);
  const move = useMoveRun(orchestrator.key);
  const [target, setTarget] = useState<string>();

  const close = () => {
    move.reset();
    setTarget(undefined);
    onClose();
  };

  return (
    <ConfirmDialog
      isOpen={Boolean(run)}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={`Move ${run?.title ?? 'the run'}`}
      confirmLabel="Move"
      pendingLabel="Moving…"
      pending={move.isPending}
      error={move.error}
      tone="primary"
      confirmDisabled={!target}
      onConfirm={() => {
        if (run && target) move.mutate({ run: run.key, instance: target }, { onSuccess: close });
      }}
    >
      {run && (
        <RadioGroup className="move-run-targets" value={target ?? null} onChange={setTarget}>
          <Label className="move-run-label">Where it carries on</Label>
          <Targets run={run} self={self} choices={choices} />
        </RadioGroup>
      )}
    </ConfirmDialog>
  );
};
