import { mkdir, readFile, realpath } from 'node:fs/promises';
import { dirname } from 'node:path';

import { AGENT_MCP_SERVER } from '@visor/shared/agent-mcp';
import {
  applyEdits,
  findNodeAtLocation,
  format,
  modify,
  parse,
  type ParseError,
  parseTree,
} from 'jsonc-parser';
import * as z from 'zod';

import { writeFileAtomic } from '@/server/files/write-atomic';
import { createSerial } from '@/server/runtime/serialize';

const EntrySchema = z.object({ serverUrl: z.optional(z.string()) });

type Entry = z.infer<typeof EntrySchema>;

type Options = {
  configFile: string;
  endpoint: () => string;
  signedIn: () => Promise<boolean>;
};

const FORMATTING = { insertSpaces: true, tabSize: 2, eol: '\n' };

// agy can leave an empty file, which means no entries rather than invalid JSON.
const read = async (file: string) => {
  try {
    const text = await readFile(file, 'utf8');

    return text.trim() ? text : undefined;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;

    throw error;
  }
};

const message = (error: unknown) => (error instanceof Error ? error.message : 'It failed.');

const parseConfig = (text: string) => {
  const errors: ParseError[] = [];
  const root: unknown = parse(text, errors, { allowTrailingComma: true });

  if (errors.length)
    throw new Error("Antigravity's MCP config isn't valid JSON, so Visor left it alone.");

  return root;
};

const entryOf = (text: string | undefined): Entry | undefined => {
  const root = text === undefined ? {} : parseConfig(text);
  const servers = z.object({ mcpServers: z.record(z.string(), z.unknown()) }).safeParse(root);
  const entry = EntrySchema.safeParse(servers.data?.mcpServers[AGENT_MCP_SERVER]);

  return entry.success ? entry.data : undefined;
};

// jsonc-parser reformats the whole object when given formattingOptions, so format only our entry.
const withEntry = (text: string | undefined, value: Entry | undefined) => {
  const before = text ?? '{}';
  const changed = applyEdits(before, modify(before, ['mcpServers', AGENT_MCP_SERVER], value, {}));
  const tree = parseTree(changed);

  const entry =
    value === undefined || !tree
      ? undefined
      : findNodeAtLocation(tree, ['mcpServers', AGENT_MCP_SERVER]);

  return entry
    ? applyEdits(
        changed,
        format(changed, { offset: entry.offset, length: entry.length }, FORMATTING),
      )
    : changed;
};

export const createAntigravityTools = ({ configFile, endpoint, signedIn }: Options) => {
  let failure: string | undefined;
  const serial = createSerial();

  // Resolve symlinks so a stowed dotfiles link stays intact.
  const write = async (text: string) => {
    await mkdir(dirname(configFile), { recursive: true });
    await writeFileAtomic(await realpath(configFile).catch(() => configFile), text);
  };

  const attempt = async (work: () => Promise<void>) => {
    try {
      await work();
      failure = undefined;
    } catch (error) {
      failure = message(error);
    }
  };

  const isAdded = async () => {
    try {
      return entryOf(await read(configFile))?.serverUrl === endpoint();
    } catch {
      return false;
    }
  };

  const add = async () => {
    const text = await read(configFile);

    if (entryOf(text)?.serverUrl !== endpoint())
      await write(withEntry(text, { serverUrl: endpoint() }));
  };

  const take = async () => {
    const text = await read(configFile);

    if (text !== undefined && entryOf(text)?.serverUrl === endpoint())
      await write(withEntry(text, undefined));
  };

  return {
    sync: () =>
      serial(() =>
        attempt(async () => {
          if (await signedIn()) await add();
        }),
      ),
    remove: () => serial(() => attempt(take)),
    status: async () => ({ added: await isAdded(), ...(failure ? { failure } : {}) }),
  };
};

export type AntigravityTools = ReturnType<typeof createAntigravityTools>;

export const antigravityNote = async (tools: Pick<AntigravityTools, 'status'>) => {
  const { added, failure } = await tools.status();

  if (failure) return `Visor's tools couldn't be added to Antigravity. ${failure}`;

  return added ? "Visor's tools were added to Antigravity as an MCP server." : undefined;
};
