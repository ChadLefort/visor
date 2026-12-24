import { getLogger } from '@logtape/logtape';
import { chatTickets, MAX_CHAT_LINKS, NewChatSchema } from '@visor/shared/chats/chats';
import type { ItemLinks, NewChatInput } from '@visor/shared/chats/chats';
import type { HandOff } from '@visor/shared/chats/hand-offs';
import type { ChatOrigin, Ticket } from '@visor/shared/chats/ticket';
import type { MentionInstance } from '@visor/shared/composer/mentions';
import { agentMentionNote } from '@visor/shared/composer/send-notes';
import type { SendNote } from '@visor/shared/composer/send-notes';
import { parseRequest, RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { newChatKey } from '@visor/shared/tasks/local-tasks';
import { PlanningSourceSchema } from '@visor/shared/todos/planning';

import type { OwnerPrincipal } from '~/server/auth/principal';
import type { HandOffs } from '~/server/chats/hand-offs';
import { linkedContext, normalizedLinks } from '~/server/chats/links';
import { withDirectoryFileContext } from '~/server/code/message-context';
import type { ContextFileReader } from '~/server/code/message-context';
import type { PlanningActions } from '~/server/planning/actions';
import { isRepository, PROJECT_ERROR } from '~/server/repositories/repositories';
import { listWorktrees } from '~/server/repositories/worktrees';
import { expandSkillCommand } from '~/server/skills/catalog';
import { requireVmHolds } from '~/server/vms/holds';
import type { Engine } from '~/server/workflow/engine';
import type { SaidBy } from '~/server/workflow/owners-word';
import {
  loadAgentCatalog,
  mentionAgentDefinitions,
} from '~/server/workflow/subagents/agent-catalog';
import { newChatWorkflow, startWorkflowStages } from '~/server/workflow/workflow-mention';

import { chatTitle } from './chat-title';
import type { ChatLimits, StartedUnder } from './start-chat-tool';

const logger = getLogger(['visor', 'chats', 'start']);

export const NEW_CHAT_ERROR =
  'Start a chat with a message or an image, an optional repository, and directory or worktree mode. A worktree needs a repository.';

export const parseNewChat = (input: unknown) => parseRequest(NewChatSchema, input, NEW_CHAT_ERROR);

type ChatActionOptions = {
  engine: () => Engine;
  settings: () => Promise<
    Pick<SettingsValues, 'skillsRoot' | 'agentsRoot' | 'workflow' | 'workflows' | 'orchestrator'>
  >;
  profileAgents: string;
  projects: () => Promise<string[]>;
  owner?: OwnerPrincipal;
  readFile?: ContextFileReader;
  handOffs?: Pick<HandOffs, 'handOff'>;
  mentionInstances?: () => readonly MentionInstance[];
  linkAdmittedChat: PlanningActions['linkAdmittedChat'];
  councilMention?: (
    text: string,
    scope: { workspace?: string; sourceProject?: string },
  ) => Promise<
    { note: Pick<SendNote, 'council'>; propose: (key: string) => Promise<void> } | undefined
  >;
  worktrees?: () => Promise<string[]>;
  linkPullTicket?: (chat: string, url: string) => Promise<void>;
  // oxlint-disable-next-line visor/comments
  /**
   * The real path of a directory the owner chose that isn't a repository, or why it can't be a chat's.
   * Only the owner's own starter has it, so nothing an agent or a link controls sets a directory.
   */
  ownerDirectory?: (path: string) => Promise<string>;
  vmFolder?: string;
  literal?: true;
};

const planningLink = (
  options: ChatActionOptions,
  input: NewChatInput['planningSource'],
  owner: OwnerPrincipal,
  limits: ChatLimits,
) => {
  if (input === undefined) return undefined;

  const source = parseRequest(PlanningSourceSchema, input);

  if (limits.sandboxed) {
    throw new RequestError(
      'invalid-request',
      'Linked planning context is unavailable for this chat.',
    );
  }

  return options.linkAdmittedChat(source, owner);
};

type Place = { sourceRepo?: string; workspace?: string; branch?: string; plainFolder?: true };

const refuseDirectory = () => new RequestError('invalid-request', PROJECT_ERROR);

const existingWorktree = async (directory: string, path: string, vmFolder?: string) => {
  const worktree = (await listWorktrees(directory, { vmFolder })).find(
    (item) => item.path === path,
  );

  if (!worktree) {
    throw new RequestError('invalid-request', "Choose one of the project's worktrees.");
  }

  return { sourceRepo: directory, workspace: worktree.path, branch: worktree.branch };
};

const placeOf = async (
  options: ChatActionOptions,
  { folder: directory, mode, worktree }: Pick<NewChatInput, 'folder' | 'mode' | 'worktree'>,
): Promise<Place> => {
  if (!directory) return {};

  const repository = (await options.projects()).includes(directory);

  if (worktree !== undefined) {
    if (!repository) throw refuseDirectory();

    return existingWorktree(directory, worktree, options.vmFolder);
  }

  if (repository || (mode === 'folder' && (await options.worktrees?.())?.includes(directory))) {
    return { sourceRepo: directory };
  }

  if (mode !== 'folder' || !options.ownerDirectory) throw refuseDirectory();

  const chosen = await options.ownerDirectory(directory);

  return {
    sourceRepo: chosen,
    ...((await isRepository(chosen)) ? {} : { plainFolder: true as const }),
  };
};

export type StartingChat = NewChatInput & { asides?: string[]; said?: SaidBy };

const runsIn = (vm: NewChatInput['vm'], place: Place) => {
  if (vm === undefined) return {};

  if (vm === null) return { workspaceRuntime: 'host' as const };

  if (!place.sourceRepo) throw refuseDirectory();

  requireVmHolds(vm, place.workspace ?? place.sourceRepo);

  return { workspaceRuntime: 'vm' as const, vm };
};

const firstMessage = async (
  options: ChatActionOptions,
  content: string,
  input: Pick<
    StartingChat,
    'folder' | 'mentions' | 'fileMentions' | 'context' | 'asides' | 'links'
  >,
) => {
  const settings = await options.settings();
  const asides = [...(input.asides ?? []), ...linkedContext(normalizedLinks(input.links ?? {}))];

  const definitions = mentionAgentDefinitions(
    await loadAgentCatalog(
      { workspace: input.folder },
      { agentsRoot: settings.agentsRoot, profileAgents: options.profileAgents },
    ),
  );

  const text = await expandSkillCommand(content, settings.skillsRoot);

  return {
    text: await withDirectoryFileContext(options.readFile, input.folder, text, input.fileMentions),
    note: (handOffs: HandOff[] = []) =>
      agentMentionNote(
        text,
        definitions,
        {
          handOffs,
          ...input.mentions,
          ...(input.context ? { context: input.context } : {}),
          ...(asides.length ? { asides } : {}),
        },
        {
          instances: options.mentionInstances?.() ?? [],
          files: input.fileMentions?.map(({ path }) => path),
        },
      ),
  };
};

const literalMessage = (
  content: string,
  input: Pick<StartingChat, 'context' | 'asides' | 'links'>,
) => {
  const asides = [...(input.asides ?? []), ...linkedContext(normalizedLinks(input.links ?? {}))];

  return {
    text: content,
    note: (handOffs: HandOff[] = []) => ({
      handOffs,
      ...(input.context ? { context: input.context } : {}),
      ...(asides.length ? { asides } : {}),
    }),
  };
};

const namedWorkflow = async (
  options: ChatActionOptions,
  content: string,
  place: { sourceRepo?: string; plainFolder?: true },
) => {
  const settings = await options.settings();

  const named = newChatWorkflow(
    content,
    settings,
    place.plainFolder ? undefined : place.sourceRepo,
  );

  return named && { ...named, settings };
};

const startingLinks = (links: ItemLinks) => {
  const pulls = [
    ...(links.guidedReview ? [{ ...links.guidedReview, guidedReview: true as const }] : []),
    ...(links.pullRequest ? [links.pullRequest] : []),
    ...(links.pullRequests ?? []),
  ];

  const [linkedTicket, ...linkedTickets] = chatTickets({
    ...(links.linkedTicket ? { linkedTicket: links.linkedTicket } : {}),
    ...(links.linkedTickets ? { linkedTickets: links.linkedTickets } : {}),
  }).slice(0, MAX_CHAT_LINKS);

  const [pullRequest, ...linkedPulls] = pulls.filter(
    (pull, index) => pulls.findIndex(({ url }) => url === pull.url) === index,
  );

  return {
    ...(linkedTicket ? { linkedTicket } : {}),
    ...(linkedTickets.length ? { linkedTickets } : {}),
    ...(pullRequest ? { pullRequest } : {}),
    ...(linkedPulls.length ? { linkedPulls } : {}),
  };
};

const chatOpening = async (
  options: ChatActionOptions,
  { content, ...input }: Omit<StartingChat, 'planningSource'>,
  origin: ChatOrigin | undefined,
) => {
  const linked = startingLinks(normalizedLinks(input.links ?? {}));
  const place = await placeOf(options, input);

  const message = options.literal
    ? literalMessage(content, input)
    : await firstMessage(options, content, { ...input, folder: place.sourceRepo });

  const workflow =
    origin || options.literal ? undefined : await namedWorkflow(options, content, place);

  const council =
    origin || options.literal || input.handOff
      ? undefined
      : await options.councilMention?.(
          content,
          place.plainFolder || !place.sourceRepo
            ? {}
            : {
                sourceProject: place.sourceRepo,
                ...(place.workspace ? { workspace: place.workspace } : {}),
              },
        );

  return { linked, place, message, workflow, council };
};

const followUp = async (
  options: ChatActionOptions,
  started: Ticket,
  { linked, place, workflow, council }: Awaited<ReturnType<typeof chatOpening>>,
) => {
  const staged =
    workflow?.workflow.outcome === 'started'
      ? await startWorkflowStages(
          options.engine(),
          workflow.settings,
          { ...started, sourceRepo: place.sourceRepo },
          workflow.choice,
        )
      : started;

  await council?.propose(started.key);

  // A chat from a pull request links its ticket too, as the agent would, without waiting on
  // GitHub; one it can't read just stays without.
  if (linked.pullRequest && !linked.linkedTicket) {
    void options.linkPullTicket?.(started.key, linked.pullRequest.url).catch((error: unknown) => {
      logger.debug("A chat's pull request ticket wasn't linked: {error}", { error });
    });
  }

  return staged;
};

export const createChatStarter =
  (options: ChatActionOptions) =>
  async (
    { content: raw, planningSource, ...input }: StartingChat,
    owner = options.owner,
    origin?: ChatOrigin,
    limits: StartedUnder = {},
    key = newChatKey(),
  ) => {
    if (!owner) throw new RequestError('invalid-request', 'Sign in to start a chat.');

    const planning = planningLink(options, planningSource, owner, limits);
    const content = raw.trim();
    const opening = await chatOpening(options, { ...input, content }, origin);
    const { linked, place, message, workflow, council } = opening;
    const { handOff } = input;
    const { handOffs } = options;

    const started = await options.engine().admit(
      {
        key,
        source: 'local',
        kind: 'chat',
        summary: chatTitle(content, {
          instances: options.mentionInstances?.(),
          models: [input.agent, handOff?.model, ...(input.mentions?.models ?? [])].filter(
            (model) => model !== undefined,
          ),
        }),
        description: message.text,
        sendNote: {
          ...message.note(),
          ...(workflow ? { workflow: workflow.workflow } : {}),
          ...council?.note,
        },
        ...place,
        ...runsIn(input.vm, place),
        images: input.images ?? [],
        workspaceMode: input.mode,
        agent: input.agent,
        ...linked,
        ...(origin ? { origin } : {}),
        ...(options.literal ? { literal: options.literal } : {}),
        ...(input.said ? { said: input.said } : {}),
        ...limits,
      },
      owner,
      planning,
      handOff && handOffs
        ? async () => message.note(await handOffs.handOff(key, key, handOff))
        : undefined,
    );

    return followUp(options, started, opening);
  };

export type ChatStarter = ReturnType<typeof createChatStarter>;
