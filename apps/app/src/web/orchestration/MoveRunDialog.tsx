import type { Ticket } from '@visor/shared/chats/ticket';
import type { Run } from '@visor/shared/workflow/orchestration';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { Monitor } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Label, RadioButton, RadioField, RadioGroup } from 'react-aria-components';

import { InstanceOption } from './InstancePicker';
import { useInstanceChoices } from './instances';
import type { InstanceChoice } from './instances';
import { useMoveRun } from './split-api';

type MoveRunDialogProps = {
  orchestrator: Pick<Ticket, 'key' | 'repository'>;
  run?: Run;
  onClose: () => void;
};

type TargetsProps = { run: Run; self?: string; choices: InstanceChoice[] };

// Every instance it could go to but the one it's on; this one too, for a run elsewhere.
const Targets: FC<TargetsProps> = ({ run, self, choices }) => (
  <>
    {run.instance && self && (
      <RadioField value={self}>
        <RadioButton className="radio-row instance-option">
          <span className="radio-indicator" aria-hidden="true" />
          <Monitor size={16} aria-hidden="true" />
          This instance
        </RadioButton>
      </RadioField>
    )}
    {choices
      .filter((choice) => choice.url !== run.instance?.url)
      .map((choice) => (
        <RadioField key={choice.url} value={choice.url} isDisabled={!choice.pickable}>
          <RadioButton className="radio-row instance-option">
            <span className="radio-indicator" aria-hidden="true" />
            <InstanceOption choice={choice} />
          </RadioButton>
        </RadioField>
      ))}
  </>
);

export const MoveRunDialog: FC<MoveRunDialogProps> = ({ orchestrator, run, onClose }) => {
  const { self, choices } = useInstanceChoices(run?.project ?? orchestrator.repository);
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
