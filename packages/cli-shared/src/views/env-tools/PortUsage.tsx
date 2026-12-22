import { useQuery } from '@tanstack/react-query';
import { useAppConfig } from '@visor/cli-shared/app/context';
import { ErrorMessage } from '@visor/cli-shared/components/ErrorMessage';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { isBackKey } from '@visor/cli-shared/navigation/keyboard';

import { PortTable } from './PortTable';
import { runningProcessesQuery } from './running-processes';

type PortUsageProps = {
  onBack?: () => void;
};

const usePortUsageKeyboard = (onBack: (() => void) | undefined) => {
  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    if (isBackKey(event.name)) onBack?.();
  });
};

export const PortUsage = ({ onBack }: PortUsageProps) => {
  const matchers = useAppConfig().process_matchers;

  const {
    data: processes = [],
    isFetching: loading,
    error,
  } = useQuery(runningProcessesQuery(matchers));

  usePortUsageKeyboard(onBack);

  if (loading) {
    return <PaneLoader label="Scanning ports..." />;
  }

  if (error) {
    return (
      <ErrorMessage message={error.message} hint="Check that lsof is installed and accessible" />
    );
  }

  return (
    <box flexDirection="column" gap={1}>
      <PortTable processes={processes} />
    </box>
  );
};
