import type { Context } from '@earendil-works/chord/context';
import { StringEnum } from '@earendil-works/pi-ai';
import { defineExtension, defineTool, section } from '@earendil-works/pi-durable';
import type { ConversationId, DocumentReader, PromptInput } from '@earendil-works/pi-durable';
import { obj, opt, str } from '@earendil-works/pi-schema';
import {
  ALL_PROJECTS_MEMORY,
  entriesOf,
  joinEntries,
  MEMORY_ENTRY_RANGE,
} from '@visor/shared/agents/memory';
import { instantDay } from '@visor/shared/calendar/calendar-view';
import { isGeneralChat } from '@visor/shared/chats/ticket';
import { localTimeZone } from '@visor/shared/time/time-zone';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';

import { personalSection, requirePersonal } from '~/server/chats/capabilities';
import { projectHolding, ProjectsDoc } from '~/server/chats/projects';
import type { ChatSearch } from '~/server/conversations/search';
import { howToReach } from '~/server/runtime/codemode-guidance';
import { sandboxedConversation } from '~/server/sandbox/tools';
import { textOutput } from '~/server/tools/text-output';
import { readOwnedItem, readOwner } from '~/server/workflow/documents';

import { MemoryDoc, memoryOn, possiblyOutdated } from './documents';
import type { MemoryState } from './documents';
import type { EntryChange } from './entry-change';
import type { MemoryStore } from './files';

export type AgentMemoryStore = Pick<
  MemoryStore,
  'read' | 'change' | 'name' | 'limit' | 'checkEntry'
>;

type ProjectReader = (
  read: DocumentReader,
  root: ConversationId,
  places: (string | undefined)[],
  context: Context,
) => Promise<string | undefined>;

export type MemoryExtensionOptions = {
  files: AgentMemoryStore;
  search?: ChatSearch;
  root: () => ConversationId;
  projectOf?: ProjectReader;
};

const projectHere: ProjectReader = async (read, root, places, context) =>
  projectHolding((await read.snapshot(ProjectsDoc, root, context))?.projects ?? {}, places);

type Place = { personal: true } | { personal: false; project?: string };

const placeOf = async (
  { root, projectOf = projectHere }: MemoryExtensionOptions,
  read: DocumentReader,
  id: ConversationId,
  context: Context,
): Promise<Place | undefined> => {
  const { item } = await readOwnedItem(read, id, context);

  if (!item) return undefined;

  if (isGeneralChat(item)) return { personal: true };

  const project = await projectOf(read, root(), [item.sourceRepo, item.workspace], context);

  return { personal: false, project };
};

const FILES = ['user', 'memory', 'project', 'projects'] as const;

const memoryId = (place: Place, file: (typeof FILES)[number]) => {
  const personal = file === 'user' || file === 'memory';

  if (place.personal) {
    if (personal) return file;

    throw new Error(
      '`project` and `projects` belong to conversations in a project. Use `user` or `memory` here.',
    );
  }

  if (personal) {
    throw new Error(
      '`user` and `memory` belong to chats without a project. Use `project` or `projects` here.',
    );
  }

  if (file === 'projects') return ALL_PROJECTS_MEMORY;

  if (!place.project) {
    throw new Error(
      "This conversation isn't in one of the owner's projects, so it has no project memory. `projects` is the one every project reads.",
    );
  }

  return place.project;
};

type Change = { action: 'add' | 'replace' | 'remove'; entry?: string; match?: string };

const matching = (entries: string[], match: string | undefined) => {
  const found = match ? entries.filter((entry) => entry.includes(match)) : [];

  if (found.length > 1) {
    throw new Error(`"${match}" is in ${found.length} entries; quote more of the one you mean.`);
  }

  return found[0];
};

// Repeating a change is harmless, since a tool call can run again after a restart.
const entryChange = (entries: string[], { action, entry, match }: Change): EntryChange => {
  if (action !== 'remove' && !entry?.trim()) throw new Error('Give the entry to save.');

  if (action !== 'add' && !match?.trim()) {
    throw new Error('Give `match`, text from the entry to replace or remove.');
  }

  const target = matching(entries, match);
  const text = entry?.trim() ?? '';

  switch (action) {
    case 'add':
      return { text };
    case 'replace':
      if (!target && !entries.includes(text)) {
        throw new Error('No entry has that text. Add it instead, or quote the entry to replace.');
      }

      return { entry: target, text };
    case 'remove':
      return { entry: target };
  }
};

const savedText = (action: Change['action'], held: string | undefined) => {
  if (action !== 'remove') return held ? `Saved, in place of: "${held}"` : 'Saved.';

  return held
    ? `Removed: "${held}"`
    : 'No entry has that text, so nothing was removed. Quote it exactly as it stands.';
};

const usage = async (files: AgentMemoryStore, id: string, text: string) =>
  `${text.length} of ${await files.limit(id)} characters`;

const createMemoryTool = (options: MemoryExtensionOptions) => {
  const { files, root } = options;

  return defineTool({
    ...toolRegistration('memory'),
    description:
      "Keep short facts that carry into later conversations. In a chat without a project, `user` is what you learn about the owner: preferences, routines, people, places, and `memory` is your own notes: setups, decisions, lessons. In a project, `project` is what holds for this repository: how it builds and tests, its conventions, what the owner corrected, and `projects` is what holds in every repository. Save what will matter again, not details of one task or what the repository's own files already say. Replace an entry that changed and remove stale ones; each has a size limit, so merge related entries when it fills up.",
    parameters: obj({
      action: StringEnum(['add', 'replace', 'remove'] as const),
      file: StringEnum(FILES),
      entry: opt(
        str({
          minLength: 1,
          maxLength: MEMORY_ENTRY_RANGE.max,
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
      const place = await placeOf(options, api, api.conversationId, context);

      if (!place) throw new Error('This conversation has no memory.');

      const id = memoryId(place, args.file);

      // Later conversations read these notes as their own, so one that works on other people's
      // content can't be the one to write them.
      if (await sandboxedConversation(api, context)) {
        throw new Error('A sandboxed chat can read memory, not change it.');
      }

      if (!memoryOn(await api.snapshot(MemoryDoc, root(), context), id)) {
        throw new Error('The owner switched that memory off in Settings, Memory.');
      }

      if (args.entry !== undefined) await files.checkEntry(args.entry);

      let held: string | undefined;

      const next = await files.change(id, (entries) => {
        const change = entryChange(entries, args);

        held = change.entry;

        return change;
      });

      return textOutput(
        `${savedText(args.action, held)}\n${files.name(id)} is ${await usage(files, id, next)}.`,
      );
    },
  });
};

const createSearchTool = (search: ChatSearch) =>
  defineTool({
    ...toolRegistration('search_chats'),
    description:
      "Search the owner's earlier Visor chats, in the app and on Discord, for something that came up before. A chat matches when it has any of the words, so search for them together, not one by one. Returns the best matches with a snippet.",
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
                `${index + 1}. ${match.title} (${instantDay(match.updatedAt, localTimeZone())}, ${match.key})\n${match.snippet}`,
            )
            .join('\n\n')
        : `No earlier chat has any of these words: ${args.query.trim().split(/\s+/).join(', ')}.`;

      return textOutput(text);
    },
  });

const OUTDATED = '(A review flagged this as possibly outdated. Check before relying on it.)';

type Block = { files: AgentMemoryStore; state: MemoryState | undefined; id: string; title: string };

const memoryBlock = async ({ files, state, id, title }: Block) => {
  const entries = entriesOf(await files.read(id));

  const shown = entries.map((entry) =>
    possiblyOutdated(state, id, entry) ? `${OUTDATED} ${entry}` : entry,
  );

  return `${title} (${await usage(files, id, joinEntries(entries))}):\n${joinEntries(shown) || '(empty)'}`;
};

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
  'What you know from earlier chats, kept with the `memory` tool. When the owner mentions something lasting about themselves while asking for something else, save that too.';

const searched = (input: PromptInput) =>
  `\`search_chats\`, ${howToReach(input)}, finds recent chats that aren't here by any of the words you give it, but chat cleanup removes old ones, so save anything worth keeping with \`memory\`.`;

const PROJECT =
  "What you know from earlier work in the owner's projects, kept with the `memory` tool. Save what will matter in later conversations, not details of this task or what the repository's own files already say.";

export const createMemoryExtension = (options: MemoryExtensionOptions) => {
  const { files, root, search } = options;

  return defineExtension({
    name: 'durable.memory',
    sections: [
      personalSection('persona', async () => (await files.read('soul')) || undefined),
      personalSection('memory', async (input, context) =>
        memorySection(
          options,
          await input.read.snapshot(MemoryDoc, root(), context),
          search ? `${PERSONAL} ${searched(input)}` : PERSONAL,
          [
            { id: 'user', title: 'About the owner, USER.md' },
            { id: 'memory', title: 'Your notes, MEMORY.md' },
          ],
        ),
      ),
      section('project_memory', async (input, context) => {
        const place = await placeOf(options, input.read, input.conversationId, context);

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
    tools: [createMemoryTool(options), ...(search ? [createSearchTool(search)] : [])],
  });
};
