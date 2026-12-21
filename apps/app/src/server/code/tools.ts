import { join } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import { StringEnum } from '@earendil-works/pi-ai';
import { defineTool } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { int, obj, opt, str } from '@earendil-works/pi-schema';
import type { GrepMatch } from '@ff-labs/fff-bun';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';

import type { Confinement } from '~/server/files/confinement';
import { textOutput } from '~/server/tools/text-output';
import { readOwnedItem } from '~/server/workflow/documents';

import type { CodeFinders } from './search/finders';

const MAX_LINE = 240;

// More context than this buries the matches, so a larger value is read as this one.
const MAX_CONTEXT = 5;

const clip = (line: string) => (line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line);

const directoryOf = (api: { env?: { cwd: string } }) => {
  if (!api.env) throw new Error('This conversation has no directory to search.');

  return api.env.cwd;
};

const formatMatches = (matches: GrepMatch[]) => {
  const files = new Map<string, string[]>();

  for (const match of matches) {
    const lines = files.get(match.relativePath) ?? [];
    const before = match.contextBefore ?? [];

    before.forEach((text, index) =>
      lines.push(`  ${match.lineNumber - before.length + index}- ${clip(text)}`),
    );
    lines.push(`  ${match.lineNumber}: ${clip(match.lineContent)}`);
    (match.contextAfter ?? []).forEach((text, index) =>
      lines.push(`  ${match.lineNumber + index + 1}- ${clip(text)}`),
    );
    files.set(match.relativePath, lines);
  }

  return [...files].map(([path, lines]) => `${path}\n${lines.join('\n')}`).join('\n\n');
};

// oxlint-disable-next-line visor/comments -- FFF indexes on the host, outside any VM
// FFF searches in the server, so it finds files outside a sandboxed chat's reach unless told.
const visibility = async (
  confinement: Confinement,
  directory: string,
  api: ToolExecutionApi,
  context: Context,
) => {
  const reach = confinement((await readOwnedItem(api, api.conversationId, context)).item);
  const refusal = reach(directory);

  if (refusal) throw new Error(refusal);

  return (path: string) => !reach(join(directory, path));
};

const CONSTRAINTS =
  'Narrow a query with constraints before the text: `*.ts`, `src/`, `!test/` or `git:modified`.';

const findFilesTool = (finders: CodeFinders, confinement: Confinement) =>
  defineTool({
    ...toolRegistration('find_files'),
    description: `Fuzzy-find files by path in the current directory; typos are fine. Git-ignored files are skipped and recently changed files rank first. ${CONSTRAINTS}`,
    parameters: obj({
      query: str({ minLength: 1, maxLength: 300 }),
      limit: opt(int({ minimum: 1, maximum: 100 })),
    }),
    replay: 'safe',
    execute: async (args, api, context) => {
      const directory = directoryOf(api);

      const [found, shown] = await Promise.all([
        finders.files(directory, args.query, args.limit ?? 30),
        visibility(confinement, directory, api, context),
      ]);

      const files = found.files.filter((file) => shown(file.path));

      const text = files.length
        ? [
            `${files.length} of ${found.total} matching files:`,
            ...files.map((file) => (file.status ? `${file.path} (${file.status})` : file.path)),
          ].join('\n')
        : 'No files match.';

      return textOutput(text);
    },
  });

const grepReport = (
  matches: GrepMatch[],
  fuzzy: GrepMatch[],
  found: { nextCursor?: unknown; regexFallbackError?: string },
) => {
  let text = 'No matches.';

  if (matches.length) text = formatMatches(matches);
  else if (fuzzy.length) {
    text = `No exact matches. Closest fuzzy matches:\n\n${formatMatches(fuzzy)}`;
  }

  // FFF stops at the limit or its time budget and hands back a cursor for the rest.
  if (found.nextCursor) {
    text = `${text}\n\nStopped before searching every file, so there may be more. Narrow the query or raise the limit.`;
  }

  if (found.regexFallbackError) {
    text = `Invalid regex, so it was searched as plain text: ${found.regexFallbackError}\n\n${text}`;
  }

  return text;
};

const grepTool = (finders: CodeFinders, confinement: Confinement) =>
  defineTool({
    ...toolRegistration('grep'),
    description: `Search file contents in the current directory. Plain text with smart case by default, or regex or fuzzy mode; a plain search with no matches retries as fuzzy. Search one identifier at a time. ${CONSTRAINTS}`,
    parameters: obj({
      query: str({ minLength: 1, maxLength: 500 }),
      mode: opt(StringEnum(['plain', 'regex', 'fuzzy'] as const)),
      context: opt(
        int({ minimum: 0, description: `Lines around each match, at most ${MAX_CONTEXT}.` }),
      ),
      limit: opt(int({ minimum: 1, maximum: 200 })),
    }),
    replay: 'safe',
    execute: async (args, api, context) => {
      const directory = directoryOf(api);

      const [finder, shown] = await Promise.all([
        finders.finder(directory),
        visibility(confinement, directory, api, context),
      ]);

      const mode = args.mode ?? 'plain';
      const pageSize = args.limit ?? 50;
      const lines = Math.min(args.context ?? 0, MAX_CONTEXT);

      const search = (grepMode: typeof mode) => {
        const result = finder.grep(args.query, {
          mode: grepMode,
          pageSize,
          beforeContext: lines,
          afterContext: lines,
          timeBudgetMs: 5000,
          enforceTimeBudget: true,
        });

        if (!result.ok) throw new Error(result.error);

        return {
          ...result.value,
          items: result.value.items.filter((match) => shown(match.relativePath)),
        };
      };

      const found = search(mode);
      const matches = found.items.slice(0, pageSize);

      const fuzzy =
        matches.length || mode !== 'plain' ? [] : search('fuzzy').items.slice(0, pageSize);

      const report = grepReport(matches, fuzzy, found);

      return textOutput(
        lines < (args.context ?? 0)
          ? `${report}\n\nContext goes up to ${MAX_CONTEXT} lines, so ${MAX_CONTEXT} are shown, not ${args.context}.`
          : report,
      );
    },
  });

export const createCodeTools = (finders: CodeFinders, confinement: Confinement) => [
  findFilesTool(finders, confinement),
  grepTool(finders, confinement),
];
