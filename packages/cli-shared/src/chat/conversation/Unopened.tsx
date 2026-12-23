import { useMutation } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { Hints } from '@visor/cli-shared/components/Hints';
import type { Move } from '@visor/cli-shared/navigation/moves';
import { useHex } from '@visor/cli-shared/theme/colors';
import { apiPath } from '@visor/shared/api/api-paths';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { OkSchema } from '@visor/shared/responses';
import { VM_SETUP_WORDS } from '@visor/shared/vms/vm-setup';

import type { Connection } from '../backend/live';
import { useDashboardPart } from '../backend/live';
import { usePaneMoves } from '../keys/keys';
import type { ChatLayout } from '../screen/layout';

type UnopenedProps = {
  chat: string;
  connection: Connection;
  layout: ChatLayout;
  reconnect: () => void;
};

const progressOf = ({ starting, vmState }: Pick<Ticket, 'starting' | 'vmState'>) => {
  if (starting?.error) return undefined;

  if (vmState && vmState !== 'stopped') return VM_SETUP_WORDS[vmState];

  return starting && 'Starting the chat...';
};

const useChatVm = ({ chat, connection, reconnect }: Omit<UnopenedProps, 'layout'>) => {
  const { chats } = useApp();

  const ticket = useDashboardPart((dashboard) =>
    conversationsOf(dashboard).find(({ key }) => key === chat),
  );

  const start = useMutation({
    mutationFn: () => chats.post(apiPath('startAgain', { key: chat }), {}, OkSchema),
    onSuccess: reconnect,
  });

  const failure = ticket?.starting?.error;
  const stopped = ticket?.vmState === 'stopped' || connection.vmStopped === true;
  const move = (label: string): Move => ({ key: 'enter', label, run: () => start.mutate() });
  const offered = failure ? 'Try again' : stopped && 'Start the VM';

  return {
    message: ticket?.starting?.message,
    moves: offered && !start.isPending ? [move(offered)] : [],
    status: start.isPending ? 'Starting the VM...' : ticket && progressOf(ticket),
    error: start.error?.message ?? failure ?? connection.error,
  };
};

export const Unopened = ({ layout, ...unopened }: UnopenedProps) => {
  const hex = useHex();
  const { message, moves, status, error } = useChatVm(unopened);

  usePaneMoves('conversation', () => moves);

  return (
    <box flexGrow={1} flexDirection="column" alignItems="center" justifyContent="center" gap={1}>
      {message && (
        <text fg={hex.text} wrapMode="word">
          {message}
        </text>
      )}
      <text fg={error && !status ? hex.error : hex.muted} wrapMode="word">
        {status ?? error ?? 'Opening the chat...'}
      </text>
      <Hints hints={moves} width={layout.columnWidth} />
    </box>
  );
};
