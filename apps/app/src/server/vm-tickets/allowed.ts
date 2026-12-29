import { MAX_CHAT_LINKS } from '@visor/shared/chats/chats';
import { DEFAULT_BRANCHES } from '@visor/shared/git/default-branch';
import { branchBelongsTo } from '@visor/shared/github/github';
import { isTicketKey } from '@visor/shared/tasks/local-tasks';
import { enabledStages, stageNeedsApproval } from '@visor/shared/workflow/workflow-config';
import type { WorkflowConfig, WorkflowStage } from '@visor/shared/workflow/workflow-config';
import {
  jiraMoveRestriction,
  jiraWaitRestriction,
  pushHoldRefusal,
  WORKFLOW_RESTRICTIONS,
} from '@visor/shared/workflow/workflow-policy';

import type { TicketGrant } from './grants';
import type { TicketAsk, TicketAskOf } from './ticket-asks';

const NOT_ITS_TICKET = 'That isn’t a ticket the owner started in this VM.';

const NOT_ITS_PULL = 'That isn’t this ticket’s pull request.';

const NOT_ITS_ISSUE = 'That isn’t this ticket’s Jira issue.';

const waitsFor = ({ name }: WorkflowStage) =>
  `This waits for the owner to approve ${name}. Finish the stages before it first.`;

type Known = {
  grants: Readonly<Record<string, TicketGrant>>;
  workflow: (id?: string) => WorkflowConfig;
  defaultBranch?: string | undefined;
};

const approvalMissing = (grant: TicketGrant, stages: WorkflowStage[], stage: WorkflowStage) => {
  const gate = stages.findLastIndex(
    (each, at) => at > 0 && at <= stages.indexOf(stage) && stageNeedsApproval(grant.mode, each),
  );

  const approved = stages.findIndex(({ id }) => id === grant.approved);
  const waiting = approved < gate ? stages[gate] : undefined;

  return waiting && waitsFor(waiting);
};

export const hasPull = ({ branches }: TicketGrant, url?: string) =>
  branches.some(({ pull }) => pull !== undefined && (url === undefined || pull === url));

const branchRefusal = (
  { key, branch, base }: TicketAskOf<'publish'>,
  { branches }: TicketGrant,
  { grants, defaultBranch }: Known,
) => {
  const own = (name: string) => branches.some((each) => each.name === name);

  if (base !== undefined && (base === branch || !(base === defaultBranch || own(base)))) {
    return `${base} isn’t the default branch or another branch this ticket published.`;
  }

  if (own(branch)) return undefined;

  // oxlint-disable-next-line visor/comments -- a branch is a file in .git/refs, and macOS and Windows ignore case in file names
  const name = branch.toLowerCase();

  if (DEFAULT_BRANCHES.has(name) || name === defaultBranch?.toLowerCase()) {
    return WORKFLOW_RESTRICTIONS.defaultPush;
  }

  if (isTicketKey(key) && !branchBelongsTo(branch, key)) {
    return `A branch of this ticket starts with ${key}.`;
  }

  if (branches.length >= MAX_CHAT_LINKS) {
    return `This ticket has published ${MAX_CHAT_LINKS} branches, which is the most it can.`;
  }

  const taken = Object.values(grants).some((other) =>
    other.branches.some((each) => each.name.toLowerCase() === name),
  );

  return taken ? `${branch} is too close to the name of a branch a ticket already has.` : undefined;
};

const publishRefusal = (ask: TicketAskOf<'publish'>, grant: TicketGrant, known: Known) => {
  if (!grant.repository || ask.repository !== grant.repository) {
    return 'That isn’t the repository of this ticket’s project.';
  }

  const stages = enabledStages(known.workflow(grant.workflow));

  const stage =
    stages.find(({ requiresPullRequest }) => requiresPullRequest) ??
    stages.findLast(({ readOnly }) => !readOnly);

  if (!stage) return 'No stage of this ticket’s workflow changes files.';

  return (
    approvalMissing(grant, stages, stage) ??
    pushHoldRefusal(grant, 'push') ??
    branchRefusal(ask, grant, known)
  );
};

const moveRefusal = ({ to }: TicketAskOf<'move'>, grant: TicketGrant, known: Known) => {
  const workflow = known.workflow(grant.workflow);
  const stages = enabledStages(workflow);
  const stage = stages.find(({ movesJira }) => movesJira);

  if (!stage || (stage.requiresPullRequest && !hasPull(grant))) {
    return jiraWaitRestriction(workflow);
  }

  const { moveTo } = workflow.jira;

  if (moveTo.length && !moveTo.some((status) => status.toLowerCase() === to.toLowerCase())) {
    return jiraMoveRestriction(workflow);
  }

  return approvalMissing(grant, stages, stage);
};

const refusalFor = (ask: TicketAsk, grant: TicketGrant, known: Known) => {
  if (ask.action === 'publish') return publishRefusal(ask, grant, known);

  if (ask.action === 'pull' || ask.action === 'log') {
    return hasPull(grant, ask.pull) ? undefined : NOT_ITS_PULL;
  }

  if (!isTicketKey(ask.key) || ask.issue !== ask.key) return NOT_ITS_ISSUE;

  return ask.action === 'move' ? moveRefusal(ask, grant, known) : undefined;
};

export const allowedAsk = (
  vm: string,
  ask: TicketAsk,
  known: Known,
): { grant: TicketGrant } | { refused: string } => {
  const grant = Object.hasOwn(known.grants, ask.key) ? known.grants[ask.key] : undefined;

  if (grant?.vm !== vm) return { refused: NOT_ITS_TICKET };

  const refused = refusalFor(ask, grant, known);

  return refused === undefined ? { grant } : { refused };
};
