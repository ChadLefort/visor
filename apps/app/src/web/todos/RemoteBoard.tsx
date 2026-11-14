import { Button } from '@visor/ui/controls';
import { Columns3 } from 'lucide-react';
import type { FC } from 'react';

import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';

import type { RemoteBoard } from './remote-board';

/** A to-do started as a workflow on another linked instance names it, and opens its Board there. */
export const RemoteBoardChip: FC<{ board: RemoteBoard }> = ({ board }) => (
  <>
    <Button
      className="todo-chip"
      aria-label={`Open the Board on ${board.name}`}
      onPress={() => void board.open()}
    >
      <Columns3 size={14} aria-hidden="true" />
      {/* The name comes last, so a long one, like a host, is what's cut short. */}
      <span>Board on {board.name}</span>
    </Button>
    <InstanceUnanswered name={board.unanswered ? board.name : undefined} />
  </>
);
