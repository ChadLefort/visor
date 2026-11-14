import { StringEnum } from '@earendil-works/pi-ai';
import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import { obj, opt, str } from '@earendil-works/pi-schema';
import { entriesOf, joinEntries } from '@visor/shared/memory';
import { toolRegistration } from '@visor/shared/tool-catalog';

import { personalSection, requirePersonal } from '@/server/chats/capabilities';
import type { ChatSearch } from '@/server/conversations/search';
import { sandboxedConversation } from '@/server/sandbox/tools';
import { textOutput } from '@/server/tools/text-output';
import { readOwner } from '@/server/workflow/documents';

import { MEMORY_LIMITS, type MemoryFile, type MemoryStore } from './files';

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

const usage = (file: MemoryFile, text: string) =>
  `${text.length} of ${MEMORY_LIMITS[file]} characters`;

const createMemoryTool = (files: MemoryStore) =>
  defineTool({
    ...toolRegistration('memory'),
    description:
      'Keep short facts that carry into every chat without a project. `user` is what you learn about the owner: preferences, routines, people, places. `memory` is your own notes: setups, decisions, lessons. Save what will matter again, not details of one task. Replace an entry that changed and remove stale ones; both files have a size limit, so merge related entries when they fill up.',
    parameters: obj({
      action: StringEnum(['add', 'replace', 'remove'] as const),
      file: StringEnum(['user', 'memory'] as const),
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
      await requirePersonal(api, api.conversationId, 'Memory and chat search', context);

      // Every chat without a project reads these notes as its own, so one that works on other
      // people's content can't be the one to write them.
      if (await sandboxedConversation(api, context))
        throw new Error('A sandboxed chat can read memory, not change it.');

      const next = await files.update(args.file, (text) => {
        const changed = joinEntries(applyChange(entriesOf(text), args));

        if (changed.length > MEMORY_LIMITS[args.file])
          throw new Error(
            `${files.name(args.file)} would be ${usage(args.file, changed)}. Merge or remove entries first.`,
          );

        return changed;
      });

      return {
        output: [
          { type: 'text', text: `Saved. ${files.name(args.file)} is ${usage(args.file, next)}.` },
        ],
      };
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
      await requirePersonal(api, api.conversationId, 'Memory and chat search', context);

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

const memoryBlock = (title: string, file: MemoryFile, text: string) =>
  `${title} (${usage(file, text)}):\n${text || '(empty)'}`;

export const createMemoryExtension = (files: MemoryStore, search: ChatSearch) =>
  defineExtension({
    name: 'durable.memory',
    sections: [
      personalSection('persona', async () => (await files.read('soul')) || undefined),
      // Read each turn, so what the agent saves shows up in the next reply.
      personalSection('memory', async () =>
        [
          "What you know from earlier chats, kept with the `memory` tool. `search_chats`, loaded with tool_search, finds recent chats that aren't here, but chat cleanup removes old ones, so save anything worth keeping with `memory`.",
          memoryBlock('About the owner, USER.md', 'user', await files.read('user')),
          memoryBlock('Your notes, MEMORY.md', 'memory', await files.read('memory')),
        ].join('\n\n'),
      ),
    ],
    tools: [createMemoryTool(files), createSearchTool(search)],
  });
