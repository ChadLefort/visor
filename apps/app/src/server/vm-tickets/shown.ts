import type { PullRequest, Ticket } from '@visor/shared/chats/ticket';
import { parsePullUrl } from '@visor/shared/github/github';
import { withSplitLane, workflowLookup } from '@visor/shared/workflow/workflow-config';
import type { WorkflowSettings } from '@visor/shared/workflow/workflow-config';

import type { Granted } from '~/server/vm-visors/shown-here';

import type { TicketGrant } from './grants';

export const knownStage = (settings: WorkflowSettings, workflow: string | undefined, id: string) =>
  withSplitLane(workflowLookup(settings)(workflow).stages).find((stage) => stage.id === id);

export const grantedView = (
  { mode, workflow, pushHold }: TicketGrant,
  settings: WorkflowSettings,
): Granted => ({
  mode,
  ...(workflow ? { workflow } : {}),
  ...(pushHold ? { pushHold } : {}),
  stageName: (id) => knownStage(settings, workflow, id)?.name ?? `Unknown stage: ${id}`,
});

const pullAt = (url: string): PullRequest => ({ number: Number(parsePullUrl(url)?.number), url });

export const withOwnPulls = (chat: Ticket, { branches }: TicketGrant): Ticket => {
  const pullRequests = branches.flatMap(({ pull }) => (pull ? [pullAt(pull)] : []));
  const pullRequest = pullRequests.at(-1);
  const { pullRequest: _pull, pullRequests: _pulls, ...rest } = chat;

  return { ...rest, results: [], ...(pullRequest ? { pullRequest, pullRequests } : {}) };
};
