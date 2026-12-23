import type { TicketStatus } from '@visor/shared/chats/ticket';

type OwnerWait = {
  status: TicketStatus;
  splitParts?: number;
  proposedCouncil?: string;
  undecidedCouncil?: string;
};

export const ownerWaitWords = ({
  status,
  splitParts,
  proposedCouncil,
  undecidedCouncil,
}: OwnerWait) => {
  if (status === 'completed') return undefined;

  if (splitParts) {
    return `Proposed a split into ${splitParts} part${splitParts === 1 ? '' : 's'}, waiting for you to start it.`;
  }

  if (proposedCouncil) {
    return `Proposed the ${proposedCouncil} council, waiting for you to start it.`;
  }

  return undecidedCouncil && `The ${undecidedCouncil} council waits for you to pick what to apply.`;
};
