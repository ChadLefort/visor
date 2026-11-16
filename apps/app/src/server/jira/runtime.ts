import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { type Conversation, Harness, type TaskId } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { ticketProjectKey } from '@visor/shared/jira-panel';
import { WorkflowControlError } from '@visor/shared/responses';
import { type CreateTicket } from '@visor/shared/types';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { projectFolders } from '@/server/chats/projects';
import { createJiraWatcher, JiraDoc } from '@/server/jira/jira';
import { recordJiraAdmission } from '@/server/jira/source-links';
import { NoTicketProject, ticketProjects } from '@/server/jira/ticket-projects';
import type { Config } from '@/server/runtime/config';
import { ensureTask } from '@/server/runtime/harness';
import { type ReadSettings } from '@/server/settings/repository';
import { type Engine } from '@/server/workflow/engine';
import { workflowStart } from '@/server/workflow/starting';

const logger = getLogger(['visor', 'jira', 'runtime']);

const context = BACKGROUND_CONTEXT;

export const createTicketAdmission =
  (dependencies: {
    engine: Engine;
    harness: Harness;
    root: Conversation;
    readSettings: ReadSettings;
    owner?: OwnerPrincipal;
  }) =>
  async (
    input: CreateTicket,
    owner = dependencies.owner,
    workspaceRuntime = input.workspaceRuntime,
  ) => {
    const { engine, harness, root, readSettings } = dependencies;

    if (!owner) throw new WorkflowControlError('invalid-request', 'Sign in to start a ticket.');

    const settings = await readSettings();

    // Only projects count: a key whose projects are all removed waits for another to be linked.
    const choices = ticketProjects(
      settings,
      input.key,
      await projectFolders(harness, root, context),
    );

    const [first] = choices;

    if (!first) throw new NoTicketProject(ticketProjectKey(input.key));

    const ticket = await engine.admit(
      {
        ...input,
        workspaceRuntime,
        source: 'jira',
        kind: 'coding',
        sourceRepo: first,
        ...(choices.length > 1 ? { projectChoices: choices } : {}),
        // Its Jira key's workflow, whatever the project it starts in follows.
        ...workflowStart(settings, { jiraProjectKey: ticketProjectKey(input.key) }),
      },
      owner,
    );

    const conversation = await engine.conversationFor(ticket.key);

    await harness.commit((tx) => recordJiraAdmission(tx, conversation.id, input), context);

    return ticket;
  };

// The watcher follows the Jira setting at startup: on, it runs (again, if an old one ended); off,
// a watcher left over from before, or from a copied profile, stops polling.
export const ensureJiraWatcher = async (
  config: Config,
  harness: Harness,
  root: Conversation,
  jiraWatcher: JiraWatcher,
) => {
  const stored = (await harness.snapshot(JiraDoc, root.id, context))?.task;

  if (!config.jiraEnabled) {
    if (!stored) return;

    await harness.abortTask(Number(stored) as TaskId, context).catch(() => {
      logger.warning('The Jira watcher could not be cancelled.');

      return undefined;
    });
    await root.commit(async (tx) => {
      delete (await tx.doc(JiraDoc, root.id)).task;
    }, context);

    return;
  }

  await root.commit(async (tx) => {
    const started = await ensureTask(tx, stored, jiraWatcher, {});

    if (started) (await tx.doc(JiraDoc, root.id)).task = started;
  }, context);
};

export type JiraWatcher = ReturnType<typeof createJiraWatcher>;

export type TicketAdmission = ReturnType<typeof createTicketAdmission>;
