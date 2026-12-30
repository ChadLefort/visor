import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation, Harness, TaskId } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { StartVm } from '@visor/shared/chats/chats';
import type { CreateTicket } from '@visor/shared/chats/ticket';
import { ticketProjectKey } from '@visor/shared/jira/jira-panel';
import type { JiraBoard } from '@visor/shared/jira/jira-panel';
import type { AgentSettings } from '@visor/shared/models/model-options';
import { RequestError } from '@visor/shared/responses';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { projectDirectories } from '~/server/chats/projects';
import { JiraIntakeError, refreshAssignedTickets, startAssignedTicket } from '~/server/jira/intake';
import type { ReadAssigned } from '~/server/jira/intake';
import type { createJiraWatcher, JiraReader, JiraTicketReader } from '~/server/jira/jira';
import { JiraDoc } from '~/server/jira/jira';
import { recordJiraAdmission } from '~/server/jira/source-links';
import { NoTicketProject, ticketProjects } from '~/server/jira/ticket-projects';
import { peerLimits } from '~/server/local-tasks/actions';
import type { Config } from '~/server/runtime/config';
import { durableId } from '~/server/runtime/durable-ids';
import { ensureTask } from '~/server/runtime/harness';
import type { ReadSettings } from '~/server/settings/repository';
import { ticketVm } from '~/server/vm-tickets/place';
import type { VmVisors } from '~/server/vm-visors/service';
import type { AdmissionLink, Engine } from '~/server/workflow/engine';
import { workflowStart } from '~/server/workflow/starting';

const logger = getLogger(['visor', 'jira', 'runtime']);

const context = BACKGROUND_CONTEXT;

type TicketStart = {
  link?: AdmissionLink;
  agent?: AgentSettings;
  workflow?: string;
  peer?: true;
  vm?: StartVm;
};

export const createTicketAdmission =
  (dependencies: {
    engine: Engine;
    harness: Harness;
    root: Conversation;
    readSettings: ReadSettings;
    vmVisors: () => Pick<VmVisors, 'tickets' | 'runsIn'>;
    owner?: OwnerPrincipal;
  }) =>
  async (input: CreateTicket, owner = dependencies.owner, start: TicketStart = {}) => {
    const { engine, harness, root, readSettings } = dependencies;

    if (!owner) throw new RequestError('invalid-request', 'Sign in to start a ticket.');

    const settings = await readSettings();

    const choices = ticketProjects(
      settings,
      input.key,
      await projectDirectories({ harness: () => harness, root: () => root, context }),
    );

    const [first] = choices;

    if (!first) throw new NoTicketProject(ticketProjectKey(input.key));

    const { workflow, workflowChoices } = workflowStart(
      settings,
      start.workflow === undefined
        ? { jiraProjectKey: ticketProjectKey(input.key) }
        : { projectWorkflow: start.workflow },
    );

    const { link, agent } = start;
    const visors = dependencies.vmVisors();
    const vm = await ticketVm(visors, input.key, first, start.vm);

    if (vm) {
      return visors.tickets.start(
        {
          vm,
          key: input.key,
          summary: input.summary,
          description: input.description,
          project: first,
          workflow,
          agent,
          byAgent: start.peer,
          link: link && (() => root.commit((tx) => link(tx, input.key), context)),
        },
        owner,
      );
    }

    const ticket = await engine.admit(
      {
        ...input,
        runsHere: true,
        source: 'jira',
        kind: 'coding',
        sourceRepo: first,
        ...(choices.length > 1 ? { projectChoices: choices } : {}),
        ...(workflow ? { workflow } : {}),
        workflowChoices,
        ...(agent ? { agent } : {}),
        ...peerLimits(start),
      },
      owner,
      link,
    );

    const conversation = await engine.conversationFor(ticket.key);

    await harness.commit((tx) => recordJiraAdmission(tx, conversation.id, input), context);

    return ticket;
  };

type AssignedJira = {
  createTicket: TicketAdmission;
  readAssignedJiraTickets: JiraReader;
  assignedTicketReader?: () => JiraTicketReader | undefined;
  readJiraBoard: () => Promise<JiraBoard>;
};

const SYNC_TIMEOUT_MS = 15_000;

export const createJiraCandidateStore = (harness: Harness, root: Conversation) => {
  let next = 0;
  let latest = 0;

  const begin = () => {
    next += 1;

    return next;
  };

  const save = async (run: number, candidates: { key: string; summary: string }[]) => {
    const previous = await harness.snapshot(JiraDoc, root.id, context);

    if (run < latest) return previous?.candidates ?? [];

    latest = run;

    if (previous?.candidates !== undefined && Bun.deepEquals(previous.candidates, candidates)) {
      return candidates;
    }

    let stored = candidates;

    await root.commit(async (tx) => {
      const watch = await tx.doc(JiraDoc, root.id);

      if (run !== latest) {
        stored = watch.candidates ?? [];

        return;
      }

      watch.candidates = candidates;
    }, context);

    return stored;
  };

  const sync = (read: ReadAssigned, shutdown: AbortSignal) => {
    if (shutdown.aborted) return;

    const run = begin();
    const signal = AbortSignal.any([shutdown, AbortSignal.timeout(SYNC_TIMEOUT_MS)]);

    void refreshAssignedTickets(signal, read)
      .then((candidates) => save(run, candidates))
      .catch(() => undefined);
  };

  const forgetAccount = () => {
    latest = begin();

    return root.commit(async (tx) => {
      const watch = await tx.doc(JiraDoc, root.id);

      Object.assign(watch, { baseline: false, seen: [] });
      delete watch.query;
      delete watch.lastPoll;
      delete watch.error;
      delete watch.waiting;
      delete watch.waitingKeys;
      delete watch.candidates;
    }, context);
  };

  return { begin, save, sync, forgetAccount };
};

export const startJiraTicket = async (
  jira: AssignedJira,
  key: string,
  run: {
    owner?: OwnerPrincipal;
    authorized: () => Promise<boolean>;
    signal: AbortSignal;
    start?: TicketStart;
  },
) => {
  const board = await jira.readJiraBoard();

  return startAssignedTicket(
    key,
    async (input) => {
      if (!(await run.authorized())) throw new JiraIntakeError('Sign in again before starting.');

      return jira.createTicket(input, run.owner, run.start);
    },
    run.signal,
    (signal) => jira.readAssignedJiraTickets(signal, board),
    board,
    jira.assignedTicketReader?.(),
  );
};

export const ensureJiraWatcher = async (
  config: Config,
  harness: Harness,
  root: Conversation,
  jiraWatcher: JiraWatcher,
) => {
  const stored = (await harness.snapshot(JiraDoc, root.id, context))?.task;

  if (!config.jiraEnabled) {
    if (!stored) return;

    await harness.abortTask(durableId<TaskId>(Number(stored)), context).catch(() => {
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

    if (!started) return;

    const watch = await tx.doc(JiraDoc, root.id);

    if (!stored) Object.assign(watch, { baseline: false, seen: [] });

    watch.task = started;
  }, context);
};

export type JiraWatcher = ReturnType<typeof createJiraWatcher>;

export type TicketAdmission = ReturnType<typeof createTicketAdmission>;
