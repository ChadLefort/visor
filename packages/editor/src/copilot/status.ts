import type { CopilotStatus } from '@visor/shared/code/copilot';
import { createStore } from 'zustand';

export const copilotStatus = createStore<{ folders: Readonly<Record<string, CopilotStatus>> }>()(
  () => ({ folders: {} }),
);

export const noteCopilotStatus = (directory: string, status: CopilotStatus) =>
  copilotStatus.setState(({ folders: directories }) => ({
    folders: { ...directories, [directory]: status },
  }));

export const copilotProblem = (status: CopilotStatus | undefined) =>
  status?.kind === 'Error' && status.message ? `Copilot: ${status.message}` : undefined;
