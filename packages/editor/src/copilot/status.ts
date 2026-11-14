import type { CopilotStatus } from '@visor/shared/code/copilot';
import { createStore } from 'zustand';

/** What Copilot last said about itself, for each folder it's running in. */
export const copilotStatus = createStore<{ folders: Readonly<Record<string, CopilotStatus>> }>()(
  () => ({ folders: {} }),
);

export const noteCopilotStatus = (folder: string, status: CopilotStatus) =>
  copilotStatus.setState(({ folders }) => ({ folders: { ...folders, [folder]: status } }));

/** What to tell the owner, when Copilot can't suggest anything until they do something. */
export const copilotProblem = (status: CopilotStatus | undefined) =>
  status?.kind === 'Error' && status.message ? `Copilot: ${status.message}` : undefined;
