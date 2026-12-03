import { basename } from 'node:path';

import packageJson from '@visor/app/package.json';
import {
  CopilotPartlyTakenSchema,
  CopilotShownSchema,
  CopilotTakenSchema,
} from '@visor/shared/code/copilot';
import { providerSettings } from '@visor/shared/code/lsp-providers';
import type { LspProvider } from '@visor/shared/code/lsp-providers';
import * as z from 'zod';

// What the editor sends. A server reads any file it's asked about, so anything else stays out.
const OPEN_METHODS = new Set(['initialized', 'shutdown', 'exit', '$/cancelRequest', '$/setTrace']);

const FILE_METHODS = new Set([
  'textDocument/didClose',
  'textDocument/didOpen',
  'textDocument/didChange',
  'textDocument/didSave',
  'textDocument/hover',
  'textDocument/definition',
  'textDocument/typeDefinition',
  'textDocument/implementation',
  'textDocument/references',
  'textDocument/prepareRename',
  'textDocument/rename',
  'textDocument/codeAction',
  'textDocument/completion',
  'textDocument/signatureHelp',
  'textDocument/diagnostic',
  'textDocument/documentSymbol',
  'textDocument/documentHighlight',
  'textDocument/inlayHint',
  'textDocument/prepareCallHierarchy',
  'textDocument/selectionRange',
]);

const COPILOT_FILE_METHODS = new Set(['textDocument/inlineCompletion', 'textDocument/didFocus']);

const CALL_METHODS = new Set(['callHierarchy/incomingCalls', 'callHierarchy/outgoingCalls']);

const inDirectory = (directory: string, uri: unknown) => {
  if (typeof uri !== 'string') return undefined;

  try {
    const root = `file://${directory}/`;
    const plain = decodeURIComponent(uri);

    return plain.startsWith(root) ? plain.slice(root.length) : undefined;
  } catch {
    return undefined;
  }
};

const isDirectory = (directory: string, uri: unknown) => {
  try {
    return typeof uri === 'string' && decodeURIComponent(uri) === `file://${directory}`;
  } catch {
    return false;
  }
};

const NestedSchema = z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())]);

// Every URI anywhere in a suggestion's data, which each server shapes its own way.
const urisIn = (value: unknown): string[] => {
  if (typeof value === 'string') return value.startsWith('file:') ? [value] : [];

  const nested = NestedSchema.safeParse(value);

  return nested.success ? Object.values(nested.data).flatMap(urisIn) : [];
};

const SuggestionDataSchema = z.looseObject({ fileName: z.optional(z.unknown()) });

// A suggestion comes back naming its file, as a path for TypeScript and a URI for others. It has to
// name one, and all of them have to be listed, so it can't be used to ask about any other file.
const suggestionAllowed = async (
  directory: string,
  data: unknown,
  listed: (path: string) => Promise<boolean>,
) => {
  const name = SuggestionDataSchema.safeParse(data).data?.fileName;

  if (name !== undefined && (typeof name !== 'string' || !name.startsWith(`${directory}/`))) {
    return false;
  }

  const uris = urisIn(data).map((uri) => inDirectory(directory, uri));
  const paths = [typeof name === 'string' ? name.slice(directory.length + 1) : undefined, ...uris];
  const named = paths.filter((path) => path !== undefined);

  if (!named.length || uris.includes(undefined)) return false;

  return (await Promise.all(named.map(listed))).every(Boolean);
};

const FileMovesSchema = z
  .array(z.looseObject({ oldUri: z.optional(z.unknown()), newUri: z.optional(z.unknown()) }))
  .check(z.minLength(1));

const movesAllowed = async (
  directory: string,
  files: unknown,
  listed: (path: string) => Promise<boolean>,
) => {
  const moves = FileMovesSchema.safeParse(files);

  if (!moves.success) return false;

  for (const { oldUri, newUri } of moves.data) {
    const from = inDirectory(directory, oldUri);

    if (
      from === undefined ||
      inDirectory(directory, newUri) === undefined ||
      !(await listed(from))
    ) {
      return false;
    }
  }

  return true;
};

const UriSchema = z.optional(z.looseObject({ uri: z.optional(z.unknown()) }));

const MessageSchema = z.looseObject({
  method: z.optional(z.unknown()),
  id: z.optional(z.unknown()),
  result: z.optional(z.unknown()),
  params: z.nullish(
    z.looseObject({
      capabilities: z.optional(z.looseObject({ workspace: z.optional(z.looseObject({})) })),
      rootUri: z.optional(z.unknown()),
      rootPath: z.optional(z.unknown()),
      workspaceFolders: z.optional(z.unknown()),
      initializationOptions: z.optional(z.unknown()),
      textDocument: UriSchema,
      data: z.optional(z.unknown()),
      files: z.optional(z.unknown()),
      query: z.optional(z.unknown()),
      item: UriSchema,
    }),
  ),
});

type Message = z.infer<typeof MessageSchema>;

const parse = (text: string) => {
  try {
    return MessageSchema.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
};

// Copilot's accept command only reports a suggestion; no other command may reach it.
const REPORTS: Readonly<Record<string, z.core.$ZodType>> = {
  'textDocument/didShowCompletion': CopilotShownSchema,
  'textDocument/didPartiallyAcceptCompletion': CopilotPartlyTakenSchema,
  'workspace/executeCommand': CopilotTakenSchema,
};

const CopilotMessageSchema = z.looseObject({
  method: z.optional(z.string()),
  params: z.optional(
    z.looseObject({
      capabilities: z.optional(z.looseObject({ workspace: z.optional(z.looseObject({})) })),
    }),
  ),
});

// A reply is empty or the settings the editor gives its server, so the page can't choose what runs.
const replyAllowed = ({ id, result }: Message, settings: Set<string>) =>
  id !== undefined &&
  (result === null ||
    result === undefined ||
    (Array.isArray(result) &&
      result.every((value: unknown) => settings.has(JSON.stringify(value)))));

const fileMessageAllowed = async (
  method: string,
  params: Message['params'],
  directory: string,
  listed: (path: string) => Promise<boolean>,
  copilot: boolean,
) => {
  if (method === 'completionItem/resolve') {
    return suggestionAllowed(directory, params?.data, listed);
  }

  if (method === 'workspace/willRenameFiles') return movesAllowed(directory, params?.files, listed);

  if (CALL_METHODS.has(method)) {
    const path = inDirectory(directory, params?.item?.uri);

    return path !== undefined && Object.keys(params ?? {}).length === 1 && listed(path);
  }

  if (!FILE_METHODS.has(method) && !(copilot && COPILOT_FILE_METHODS.has(method))) return false;

  const path = inDirectory(directory, params?.textDocument?.uri);

  // Closing asks for nothing, and a file that was just moved or removed is no longer listed.
  if (method === 'textDocument/didClose') return path !== undefined;

  return path !== undefined && listed(path);
};

// oxlint-disable-next-line visor/comments
// Copilot's identity and directory come from the backend, never from page-supplied options.
const copilotInitialize = (message: Message, directory: string) => {
  const { params } = message;

  return JSON.stringify({
    ...message,
    params: {
      ...params,
      initializationOptions: {
        editorInfo: { name: 'Visor', version: packageJson.version },
        editorPluginInfo: { name: 'visor', version: packageJson.version },
      },
      workspaceFolders: [{ uri: params?.rootUri, name: basename(directory) }],
      capabilities: {
        ...params?.capabilities,
        workspace: { ...params?.capabilities?.workspace, workspaceFolders: true },
      },
    },
  });
};

export const createMessageAdapter = (provider: LspProvider, directory: string) => {
  const settings = new Set(
    providerSettings(provider, [{ section: 'js/ts' }, { section: 'css' }, {}]).map((value) =>
      JSON.stringify(value),
    ),
  );

  return async (text: string, listed: (path: string) => Promise<boolean>) => {
    const message = parse(text);

    if (!message || (provider === 'copilot' && !CopilotMessageSchema.safeParse(message).success)) {
      return undefined;
    }

    const { method, params } = message;

    if (method === undefined) return replyAllowed(message, settings) ? text : undefined;

    if (method === 'initialize') {
      if (
        !isDirectory(directory, params?.rootUri) ||
        params?.rootPath ||
        params?.workspaceFolders ||
        params?.initializationOptions !== undefined
      ) {
        return undefined;
      }

      if (provider !== 'copilot') return text;

      return copilotInitialize(message, directory);
    }

    if (typeof method !== 'string') return undefined;

    if (provider === 'copilot' && REPORTS[method]) {
      return z.safeParse(REPORTS[method], params).success ? text : undefined;
    }

    if (OPEN_METHODS.has(method)) return text;

    if (method === 'workspace/symbol') {
      return typeof params?.query === 'string' && Object.keys(params).length === 1
        ? text
        : undefined;
    }

    return (await fileMessageAllowed(method, params, directory, listed, provider === 'copilot'))
      ? text
      : undefined;
  };
};
