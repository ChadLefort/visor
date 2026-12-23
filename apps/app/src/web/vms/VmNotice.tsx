import type { UseQueryResult } from '@tanstack/react-query';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { VmSetupStep } from '@visor/shared/vms/vm-protocol';
import { VM_SETUP_WORDS } from '@visor/shared/vms/vm-setup';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { ApiError, errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Server } from 'lucide-react';
import { useEffect } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useStartAgain } from './hooks';
import { isVmStopped } from './vm-stopped';

export const VmStep: FC<{ step: VmSetupStep }> = ({ step }) => (
  <p className="notice" role="status">
    <Server size={15} aria-hidden="true" />
    {VM_SETUP_WORDS[step]}
  </p>
);

type StoppedVmProps = { chatKey: string; onStarted: () => void };

const StoppedVm: FC<StoppedVmProps> = ({ chatKey, onStarted }) => {
  const start = useStartAgain(chatKey);

  return (
    <div className="notice" role="status">
      <Server size={15} aria-hidden="true" />
      <p>
        {VM_WORDS.stopped}{' '}
        <Button
          className="text-button"
          isDisabled={start.isPending}
          onPress={() => start.mutate(undefined, { onSuccess: onStarted })}
        >
          {start.isPending ? VM_WORDS.starting : VM_WORDS.start}
        </Button>
      </p>
    </div>
  );
};

type ChatVmNoticeProps = {
  chatKey: string;
  vmState: Ticket['vmState'];
  snapshot: UseQueryResult<ConversationSnapshot>;
};

export const ChatVmNotice: FC<ChatVmNoticeProps> = ({ chatKey, vmState, snapshot }) => {
  const { data, error, isFetching, refetch } = snapshot;

  useEffect(() => {
    if (!vmState) return;

    return () => void refetch({ cancelRefetch: false });
  }, [vmState, refetch]);

  if (vmState && vmState !== 'stopped') return <VmStep step={vmState} />;

  if (vmState === 'stopped' || isVmStopped(error)) {
    return <StoppedVm chatKey={chatKey} onStarted={() => void refetch()} />;
  }

  if (isFetching || !error || (data && !(error instanceof ApiError))) return null;

  return <ErrorNotice retry={() => void refetch()}>{errorText(error)}</ErrorNotice>;
};
