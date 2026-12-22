import { useMutation } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { Hints } from '@visor/cli-shared/components/Hints';
import type { Move } from '@visor/cli-shared/navigation/moves';
import { useHex } from '@visor/cli-shared/theme/colors';
import { apiPath } from '@visor/shared/api/api-paths';
import { worksInVm } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { VmResults } from '@visor/shared/vms/vm-protocol';
import { VM_SETUP_WORDS } from '@visor/shared/vms/vm-setup';

import type { Connection } from '../backend/live';
import { useDashboardPart } from '../backend/live';
import { useVmDoing } from '../facts/vms';
import { usePaneMoves } from '../keys/keys';
import type { ChatLayout } from '../screen/layout';

type UnopenedProps = {
  chat: string;
  connection: Connection;
  layout: ChatLayout;
  reconnect: () => void;
};

const useStoppedVm = ({ chat, connection, reconnect }: Omit<UnopenedProps, 'layout'>) => {
  const { chats } = useApp();

  const vm = useDashboardPart((dashboard) => {
    const ticket = conversationsOf(dashboard).find(({ key }) => key === chat);

    return ticket && worksInVm(ticket) ? ticket.vm : undefined;
  });

  const doing = useVmDoing(connection.error ? vm : undefined);

  const start = useMutation({
    mutationFn: (folder: string) =>
      chats.post(apiPath('vmAction', { action: 'start' }), { folder }, VmResults.start),
    onSettled: reconnect,
  });

  const moves: Move[] =
    vm && doing === 'stopped' && !start.isPending
      ? [{ key: 'enter', label: 'Start the VM', run: () => start.mutate(vm) }]
      : [];

  const step = doing && doing !== 'stopped' ? VM_SETUP_WORDS[doing] : undefined;

  return { moves, status: start.isPending ? 'Starting the VM...' : step, failed: start.error };
};

export const Unopened = ({ layout, ...unopened }: UnopenedProps) => {
  const hex = useHex();
  const { moves, status, failed } = useStoppedVm(unopened);
  const error = failed?.message ?? unopened.connection.error;

  usePaneMoves('conversation', () => moves);

  return (
    <box flexGrow={1} flexDirection="column" alignItems="center" justifyContent="center">
      <text fg={error && !status ? hex.error : hex.muted} wrapMode="word">
        {status ?? error ?? 'Opening the chat...'}
      </text>
      <Hints hints={moves} width={layout.columnWidth} />
    </box>
  );
};
