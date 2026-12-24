import { offeredRuntimes } from '@visor/shared/chats/workspace-runtimes';
import type { StartRuntime } from '@visor/shared/chats/workspace-runtimes';
import type { FC } from 'react';

import { useInstalledTools } from '~/web/data/installed-tools';

import { START_RUNTIMES } from './workspace-runtimes';
import { WorkspaceRuntimeChoice } from './WorkspaceRuntimeChoice';

type StartRuntimeChoiceProps = {
  value: StartRuntime;
  onChange: (value: StartRuntime) => void;
  isDisabled?: boolean;
  compact?: boolean;
};

export const StartRuntimeChoice: FC<StartRuntimeChoiceProps> = (props) => (
  <WorkspaceRuntimeChoice
    {...props}
    options={START_RUNTIMES}
    offered={offeredRuntimes(useInstalledTools()?.vm)}
  />
);
