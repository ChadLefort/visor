import { getLogger } from '@logtape/logtape';
import {
  chatTickets,
  type ItemLinks,
  MAX_CHAT_LINKS,
  type NewChatInput,
  NewChatSchema,
} from '@visor/shared/chats';
import type { HandOff } from '@visor/shared/hand-offs';
import type { MentionInstance } from '@visor/shared/mentions';
import { PlanningSourceSchema } from '@visor/shared/planning';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';
import { agentMentionNote, type SendNote } from '@visor/shared/send-notes';
import type { SettingsValues } from '@visor/shared/settings';
import { newChatKey } from '@visor/shared/tasks/local-tasks';
import type { ChatOrigin, Ticket } from '@visor/shared/types';

import type { OwnerPrincipal } from '~/server/auth/principal';
import type { HandOffs } from '~/server/chats/hand-offs';
import { linkedContext, normalizedLinks } from '~/server/chats/links';
import { type ContextFileReader, withFolderFileContext } from '~/server/code/message-context';
import type { PlanningActions } from '~/server/planning/actions';
import { isRepository, PROJECT_ERROR } from '~/server/repositories/repositories';
import { listWorktrees } from '~/server/repositories/worktrees';
import { expandSkillCommand } from '~/server/skills/catalog';
import type { Engine } from '~/server/workflow/engine';
import {
  loadAgentCatalog,
  mentionAgentDefinitions,
} from '~/server/workflow/subagents/agent-catalog';
import { newChatWorkflow, startWorkflowStages } from '~/server/workflow/workflow-mention';

import type { ChatLimits } from './start-chat-tool';
import { firstLine } from './text';

const logger = getLogger(['visor', 'chats', 'start']);

export const NEW_CHAT_ERROR =
  'Start a chat with a message or an image, an optional repository, and folder or worktree mode. A worktree needs a repository.';

export const parseNewChat = (input: unknown) => parseRequest(NewChatSchema, input, NEW_CHAT_ERROR);

const chatTitle = (content: string) => firstLine(content, 80, 'Chat');

type ChatActionOptions = {
  engine: () => Engine;
  settings: () => Promise<
    Pick<SettingsValues, 'skillsRoot' | 'agentsRoot' | 'workflow' | 'workflows' | 'orchestrator'>
  >;
  /** The `agents` folder in Visor's profile, read beside the Agents directory setting's. */
  profileAgents: string;
  projects: () => Promise<string[]>;
  owner?: OwnerPrincipal;
  readFile?: ContextFileReader;
  handOffs?: Pick<HandOffs, 'handOff'>;
  mentionInstances?: () => readonly MentionInstance[];
  linkAdmittedChat?: PlanningActions['linkAdmittedChat'];
  councilMention?: (
    text: string,
    scope: { workspace?: string; sourceProject?: string },
  ) => Promise<
    { note: Pick<SendNote, 'council'>; propose: (key: string) => Promise<void> } | undefined
  >;
  worktrees?: () => Promise<string[]>;
  linkPullTicket?: (chat: string, url: string) => Promise<void>;
  /**
   * The real path of a folder the owner chose that isn't a repository, or why it can't be a chat's.
   * Only the owner's own starter has it, so nothing an agent or a link controls sets a folder.
   */
  ownerFolder?: (path: string) => Promise<string>;
  /**
   * The first message is text the owner didn't write, like an agent's todo: it goes word for word,
   * with no skill, workflow or mention read in it. Only a starter made for that text sets it.
   */
  literal?: true;
};

// A chat started from a todo or event links to it as it's admitted, and reads it as context.
const planningLink = (
  options: ChatActionOptions,
  input: NewChatInput['planningSource'],
  owner: OwnerPrincipal,
  limits: ChatLimits,
) => {
  if (input === undefined) return undefined;

  const source = parseRequest(PlanningSourceSchema, input);

  if (!options.linkAdmittedChat || limits.sandboxed) {
    throw new WorkflowControlError(
      'invalid-request',
      'Linked planning context is unavailable for this chat.',
    );
  }

  return options.linkAdmittedChat(source, owner);
};

type Place = { sourceRepo?: string; workspace?: string; branch?: string; plainFolder?: true };

const refuseFolder = () => new WorkflowControlError('invalid-request', PROJECT_ERROR);

const existingWorktree = async (folder: string, path: string) => {
  const worktree = (await listWorktrees(folder)).find((item) => item.path === path);

  if (!worktree)
    throw new WorkflowControlError('invalid-request', "Choose one of the project's worktrees.");

  return { sourceRepo: folder, workspace: worktree.path, branch: worktree.branch };
};

/**
 * Where a chat works: one of the owner's projects, maybe in one of its worktrees, or for a folder
 * chat a worktree of one or on the board. Only the owner's own starter may pass any other
 * folder they chose, which `ownerFolder` checks.
 */
const placeOf = async (
  options: ChatActionOptions,
  { folder, mode, worktree }: Pick<NewChatInput, 'folder' | 'mode' | 'worktree'>,
): Promise<Place> => {
  if (!folder) return {};

  const repository = (await options.projects()).includes(folder);

  if (worktree !== undefined) {
    if (!repository) throw refuseFolder();

    return existingWorktree(folder, worktree);
  }

  if (repository || (mode === 'folder' && (await options.worktrees?.())?.includes(folder)))
    return { sourceRepo: folder };

  if (mode !== 'folder' || !options.ownerFolder) throw refuseFolder();

  const chosen = await options.ownerFolder(folder);

  return {
    sourceRepo: chosen,
    ...((await isRepository(chosen)) ? {} : { plainFolder: true as const }),
  };
};

type StartingChat = NewChatInput & { asides?: string[] };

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

  const text = expandSkillCommand(content, settings.skillsRoot);

  return {
    text: await withFolderFileContext(options.readFile, input.folder, text, input.fileMentions),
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
  const pulls = [...(links.pullRequest ? [links.pullRequest] : []), ...(links.pullRequests ?? [])];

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
    origin || options.literal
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
  if (linked.pullRequest && !linked.linkedTicket)
    void options.linkPullTicket?.(started.key, linked.pullRequest.url).catch((error: unknown) => {
      logger.debug("A chat's pull request ticket wasn't linked: {error}", { error });
    });

  return staged;
};

export const createChatStarter =
  (options: ChatActionOptions) =>
  async (
    { content: raw, planningSource, ...input }: StartingChat,
    owner = options.owner,
    origin?: ChatOrigin,
    limits: ChatLimits = {},
    key = newChatKey(),
  ) => {
    if (!owner) throw new WorkflowControlError('invalid-request', 'Sign in to start a chat.');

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
        summary: chatTitle(content),
        description: message.text,
        sendNote: {
          ...message.note(),
          ...(workflow ? { workflow: workflow.workflow } : {}),
          ...council?.note,
        },
        ...place,
        images: input.images ?? [],
        workspaceMode: input.mode,
        agent: input.agent,
        ...linked,
        ...(origin ? { origin } : {}),
        ...(options.literal ? { literal: options.literal } : {}),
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
