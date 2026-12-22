import type { UseQueryResult } from '@tanstack/react-query';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { VmSetupStep } from '@visor/shared/vms/vm-protocol';
import { VM_SETUP_WORDS } from '@visor/shared/vms/vm-setup';
import { ApiError, errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Server } from 'lucide-react';
import { useEffect } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useStartVm, useVmDoing } from './hooks';

const SetupStep: FC<{ step: VmSetupStep }> = ({ step }) => (
  <p className="notice" role="status">
    <Server size={15} aria-hidden="true" />
    {VM_SETUP_WORDS[step]}
  </p>
);

export const VmSetup: FC<{ setupKey: string }> = ({ setupKey }) => {
  const { data: doing } = useVmDoing(setupKey);

  return doing && doing !== 'stopped' ? <SetupStep step={doing} /> : null;
};

const StoppedVm: FC<{ vm: string }> = ({ vm }) => {
  const start = useStartVm();

  return (
    <div className="notice" role="status">
      <Server size={15} aria-hidden="true" />
      <p>
        This chat’s VM is stopped. Start it to carry on here.{' '}
        <Button
          className="text-button"
          isDisabled={start.isPending}
          onPress={() => start.mutate(vm)}
        >
          {start.isPending ? 'Starting the VM…' : 'Start the VM'}
        </Button>
      </p>
    </div>
  );
};

type ChatVmNoticeProps = { vm: string; snapshot: UseQueryResult<ConversationSnapshot> };

export const ChatVmNotice: FC<ChatVmNoticeProps> = ({ vm, snapshot }) => {
  const { data: doing, isPending } = useVmDoing(vm);
  const { data, error, isFetching, refetch } = snapshot;
  const busy = doing !== undefined;

  useEffect(() => {
    if (!busy) return;

    return () => void refetch({ cancelRefetch: false });
  }, [busy, refetch]);

  if (doing === 'stopped') return <StoppedVm vm={vm} />;

  if (doing) return <SetupStep step={doing} />;

  if (isPending || isFetching || !error || (data && !(error instanceof ApiError))) return null;

  return <ErrorNotice retry={() => void refetch()}>{errorText(error)}</ErrorNotice>;
};
