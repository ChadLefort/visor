import { useHex } from '@visor/cli-shared/theme/colors';
import { WORKFLOW_NOTE_WORDS } from '@visor/shared/chats/transcript';
import type { SendOutcome } from '@visor/shared/chats/transcript';
import { modelReference } from '@visor/shared/models/model-options';

import { useModelNames } from '../agents/useAgentModel';

const workflowNote = ({ name, outcome }: NonNullable<SendOutcome['workflow']>) => {
  const { before = '', named, after = '' } = WORKFLOW_NOTE_WORDS[outcome];

  return `${before}${named ? name : ''}${after}`;
};

type SendNotesProps = Pick<SendOutcome, 'switched' | 'workflow'>;

export const SendNotes = ({ switched, workflow }: SendNotesProps) => {
  const hex = useHex();
  const nameOf = useModelNames(switched !== undefined);

  const model =
    switched &&
    [nameOf(modelReference(switched.provider, switched.modelId)), switched.thinkingLevel]
      .filter(Boolean)
      .join(' ');

  return (
    <>
      {model && <text fg={hex.muted}>{`Switched to ${model}`}</text>}
      {workflow && <text fg={hex.muted}>{workflowNote(workflow)}</text>}
    </>
  );
};
