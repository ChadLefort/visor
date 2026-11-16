import type { Context } from '@earendil-works/chord/context';
import { StringEnum } from '@earendil-works/pi-ai';
import {
  type ConversationId,
  defineExtension,
  defineTool,
  type DocumentReader,
  section,
} from '@earendil-works/pi-durable';
import { obj, opt, str } from '@earendil-works/pi-schema';
import { ALL_PROJECTS_MEMORY, entriesOf, joinEntries } from '@visor/shared/memory';
import { toolRegistration } from '@visor/shared/tool-catalog';
import { isGeneralChat } from '@visor/shared/types';

import { personalSection, requirePersonal } from '@/server/chats/capabilities';
import { projectHolding, ProjectsDoc } from '@/server/chats/projects';
import type { ChatSearch } from '@/server/conversations/search';
import { sandboxedConversation } from '@/server/sandbox/tools';
import { textOutput } from '@/server/tools/text-output';
import { readOwnedItem, readOwner } from '@/server/workflow/documents';

import { MemoryDoc, memoryOn, type MemoryState, possiblyOutdated } from './documents';
import type { MemoryStore } from './files';

type MemoryExtensionOptions = {
  files: MemoryStore;
  search: ChatSearch;
  /** The conversation that holds the memory switches and the owner's projects. */
  root: () => ConversationId;
};

/** Which memories a conversation has: the bot's without a project, its project's within one. */
type Place = { personal: true } | { personal: false; project?: string };

const placeOf = async (
  read: DocumentReader,
  id: ConversationId,
  root: ConversationId,
  context: Context,
): Promise<Place | undefined> => {
  const { item } = await readOwnedItem(read, id, context);

  if (!item) return undefined;

  if (isGeneralChat(item)) return { personal: true };

  const projects = (await read.snapshot(ProjectsDoc, root, context))?.projects ?? {};

  return { personal: false, project: projectHolding(projects, [item.sourceRepo, item.workspace]) };
};

const FILES = ['user', 'memory', 'project', 'projects'] as const;

// The memory a tool call names, which has to be one of the conversation's own.
const memoryId = (place: Place, file: (typeof FILES)[number]) => {
  const personal = file === 'user' || file === 'memory';

  if (place.personal) {
    if (personal) return file;

    throw new Error(
      '`project` and `projects` belong to conversations in a project. Use `user` or `memory` here.',
    );
  }

  if (personal)
    throw new Error(
      '`user` and `memory` belong to chats without a project. Use `project` or `projects` here.',
    );

  if (file === 'projects') return ALL_PROJECTS_MEMORY;

  if (!place.project)
    throw new Error(
      "This conversation isn't in one of the owner's projects, so it has no project memory. `projects` is the one every project reads.",
    );

  return place.project;
};

type Change = { action: 'add' | 'replace' | 'remove'; entry?: string; match?: string };

const matching = (entries: string[], match: string | undefined) => {
  const found = match ? entries.filter((entry) => entry.includes(match)) : [];

  if (found.length > 1)
    throw new Error(`"${match}" is in ${found.length} entries; quote more of the one you mean.`);

  return found[0];
};

// Repeating a change is harmless, since a tool call can run again after a restart.
const applyChange = (entries: string[], { action, entry, match }: Change) => {
  if (action !== 'remove' && !entry?.trim()) throw new Error('Give the entry to save.');

  const target = matching(entries, match);
  const text = entry?.trim() ?? '';

  switch (action) {
    case 'add':
      return entries.includes(text) ? entries : [...entries, text];
    case 'replace':
      if (!target && !entries.includes(text))
        throw new Error('No entry has that text. Add it instead, or quote the entry to replace.');

      return entries.map((value) => (value === target ? text : value));
    case 'remove':
      return entries.filter((value) => value !== target);
  }
};

const usage = (files: MemoryStore, id: string, text: string) =>
  `${text.length} of ${files.limit(id)} characters`;

const createMemoryTool = ({ files, root }: MemoryExtensionOptions) =>
  defineTool({
    ...toolRegistration('memory'),
    description:
      "Keep short facts that carry into later conversations. In a chat without a project, `user` is what you learn about the owner: preferences, routines, people, places, and `memory` is your own notes: setups, decisions, lessons. In a project, `project` is what holds for this repository: how it builds and tests, its conventions, what the owner corrected, and `projects` is what holds in every repository. Save what will matter again, not details of one task or what the repository's own files already say. Replace an entry that changed and remove stale ones; each has a size limit, so merge related entries when it fills up.",
    parameters: obj({
      action: StringEnum(['add', 'replace', 'remove'] as const),
      file: StringEnum(FILES),
      entry: opt(
        str({
          minLength: 1,
          maxLength: 1000,
          description: 'The new entry for add and replace.',
        }),
      ),
      match: opt(
        str({
          minLength: 1,
          maxLength: 300,
          description: 'Text from the one existing entry to replace or remove.',
        }),
      ),
    }),
    replay: 'safe',
    execute: async (args, api, context) => {
      const place = await placeOf(api, api.conversationId, root(), context);

      if (!place) throw new Error('This conversation has no memory.');

      const id = memoryId(place, args.file);

      // Later conversations read these notes as their own, so one that works on other people's
      // content can't be the one to write them.
      if (await sandboxedConversation(api, context))
        throw new Error('A sandboxed chat can read memory, not change it.');

      if (!memoryOn(await api.snapshot(MemoryDoc, root(), context), id))
        throw new Error('The owner switched that memory off in Settings, Memory.');

      const next = await files.update(id, (text) => {
        const changed = joinEntries(applyChange(entriesOf(text), args));

        if (changed.length > files.limit(id))
          throw new Error(
            `${files.name(id)} would be ${usage(files, id, changed)}. Merge or remove entries first.`,
          );

        return changed;
      });

      return textOutput(`Saved. ${files.name(id)} is ${usage(files, id, next)}.`);
    },
  });

const createSearchTool = (search: ChatSearch) =>
  defineTool({
    ...toolRegistration('search_chats'),
    description:
      "Search the owner's earlier Visor chats, in the app and on Discord, for something that came up before. Returns the best matches with a snippet.",
    parameters: obj({
      query: str({
        minLength: 1,
        maxLength: 200,
        description: 'A few distinctive words.',
      }),
    }),
    replay: 'safe',
    execute: async (args, api, context) => {
      await requirePersonal(api, api.conversationId, 'Chat search', context);

      const matches = await search(
        args.query,
        await readOwner(api, api.conversationId, context),
        context,
      );

      const text = matches.length
        ? matches
            .map(
              (match, index) =>
                `${index + 1}. ${match.title} (${match.updatedAt.slice(0, 10)}, ${match.key})\n${match.snippet}`,
            )
            .join('\n\n')
        : 'No earlier chat mentions that.';

      return textOutput(text);
    },
  });

/** What a prompt says of an entry a review called outdated: these words and nothing the review wrote. */
const OUTDATED = '(A review flagged this as possibly outdated. Check before relying on it.)';

type Block = { files: MemoryStore; state: MemoryState | undefined; id: string; title: string };

// A memory as its entries, with its size against its limit so the agent knows when to merge.
const memoryBlock = async ({ files, state, id, title }: Block) => {
  const entries = entriesOf(await files.read(id));

  const shown = entries.map((entry) =>
    possiblyOutdated(state, id, entry) ? `${OUTDATED} ${entry}` : entry,
  );

  return `${title} (${usage(files, id, joinEntries(entries))}):\n${joinEntries(shown) || '(empty)'}`;
};

// The memories that are switched on, as one section, or none when they're all off.
const memorySection = async (
  { files }: Pick<MemoryExtensionOptions, 'files'>,
  state: MemoryState | undefined,
  intro: string,
  memories: { id: string; title: string }[],
) => {
  const on = memories.filter(({ id }) => memoryOn(state, id));

  if (!on.length) return undefined;

  const blocks = await Promise.all(on.map((memory) => memoryBlock({ files, state, ...memory })));

  return [intro, ...blocks].join('\n\n');
};

const PERSONAL =
  "What you know from earlier chats, kept with the `memory` tool. `search_chats`, loaded with tool_search, finds recent chats that aren't here, but chat cleanup removes old ones, so save anything worth keeping with `memory`.";

const PROJECT =
  "What you know from earlier work in the owner's projects, kept with the `memory` tool. Save what will matter in later conversations, not details of this task or what the repository's own files already say.";

export const createMemoryExtension = (options: MemoryExtensionOptions) => {
  const { files, root } = options;

  return defineExtension({
    name: 'durable.memory',
    sections: [
      personalSection('persona', async () => (await files.read('soul')) || undefined),
      // Read each turn, so what the agent saves shows up in the next reply.
      personalSection('memory', async (input, context) =>
        memorySection(options, await input.read.snapshot(MemoryDoc, root(), context), PERSONAL, [
          { id: 'user', title: 'About the owner, USER.md' },
          { id: 'memory', title: 'Your notes, MEMORY.md' },
        ]),
      ),
      // A project's conversations, its tickets and their subagents read its memory the same way.
      section('project_memory', async (input, context) => {
        const place = await placeOf(input.read, input.conversationId, root(), context);

        if (!place || place.personal) return undefined;

        return memorySection(
          options,
          await input.read.snapshot(MemoryDoc, root(), context),
          PROJECT,
          [
            { id: ALL_PROJECTS_MEMORY, title: 'Every project, PROJECTS.md' },
            ...(place.project ? [{ id: place.project, title: 'This project' }] : []),
          ],
        );
      }),
    ],
    tools: [createMemoryTool(options), createSearchTool(options.search)],
  });
};
