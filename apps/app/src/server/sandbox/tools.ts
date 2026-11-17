import { tmpdir } from 'node:os';
import { relative } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import {
  type ConversationId,
  defineExtension,
  type ToolExecutionApi,
  type ToolRegistration,
} from '@earendil-works/pi-durable';
import {
  type BashExecution,
  createBashTool,
  createEditTool,
  createReadTool,
  createWriteTool,
  type ImageProcessor,
} from '@earendil-works/pi-durable/tools';

import { memoPromise } from '@/server/cache/promises';
import { councilMemberRule } from '@/server/council/documents';
import { canonicalPath, FileAccessDenied, fileEnvironment } from '@/server/files/access';
import { contains } from '@/server/files/paths';
import type { FolderInstructionsNote } from '@/server/instructions/project-instructions';
import { readOwnedItem } from '@/server/workflow/documents';
import { keepsToWorktree } from '@/server/workflow/guard';

import { accessTo, type SandboxRule } from './rules';
import { type Sandbox, sandboxExecution } from './shell';

const PRIVATE = "That's private to the app: no conversation can read or change it.";

// Scripts run outside the sandbox with their secrets, memory is every chat's own notes, and the app
// loads what Pi's settings name, so all three stay the owner's to write.
const READ_ONLY =
  "A sandboxed chat can read the owner's scripts, memory and Pi settings, not change them. Write in this chat's own folder and ask the owner to move it.";

const UNCONFINED =
  "This chat runs in a sandbox, and this machine has none that works, so its commands are off until it does. On Linux that takes bubblewrap, and as root one that can mount /proc. Or turn off the cron's sandbox.";

type ReadableOptions = {
  api: ToolExecutionApi;
  context: Context;
  rules: readonly SandboxRule[];
  write?: boolean;
};

type SandboxOptions = {
  rules: readonly SandboxRule[];
  /** This machine's sandbox, found once at startup; `null` means none, so commands refuse to run. */
  sandbox: Sandbox | null;
  prepareWorkspace?: (
    execution: BashExecution,
    api: ShellPreparationApi,
    context: Context,
  ) => void | Promise<void>;
  /** After a file tool reads or changes a file, with the conversation's folder and the path it gave. */
  onFileUse?: FolderInstructionsNote;
};

// A memory review reads its project to check entries against it, and changes nothing there.
const REVIEW_ONLY = 'A memory review only reads. Report what you found in your reply.';

export type ShellPreparationApi = Pick<
  ToolExecutionApi,
  'snapshot' | 'snapshotAsOf' | 'conversationId'
>;

/**
 * Whether the conversation works in the sandbox: a sandboxed cron's chat, one it started, and their
 * subagents. Everything else is plain Pi.
 */
export const sandboxedConversation = async (api: ShellPreparationApi, context: Context) =>
  (await readOwnedItem(api, api.conversationId, context)).item?.sandboxed === true;

// A council's worker writes only in its own worktree, as its run registered it.
const workerWorktree = async (api: ToolExecutionApi, owner: ConversationId, context: Context) => {
  if (owner === api.conversationId) return undefined;

  const rule = await councilMemberRule(api, owner, api.conversationId, context);

  return rule && 'worktree' in rule ? rule.worktree : undefined;
};

// The one folder outside temp that a conversation's edits stay in, when they stay in one: a
// council worker's own worktree, or the worktree of staged work and guarded chats.
const editFolder = async (
  api: ToolExecutionApi,
  { owner, item }: Awaited<ReturnType<typeof readOwnedItem>>,
  context: Context,
) => {
  if (!item?.workspace) return undefined;

  return (
    (await workerWorktree(api, owner, context)) ??
    (keepsToWorktree(item) ? item.workspace : undefined)
  );
};

export const conversationEnvironment = async ({
  api,
  context,
  rules,
  write: writing = false,
}: ReadableOptions) => {
  const { env } = api;

  if (!env) throw new Error('This conversation has no file environment.');

  const owned = await readOwnedItem(api, api.conversationId, context);
  const { item } = owned;
  const folder = await editFolder(api, owned, context);
  const roots = folder ? [folder, tmpdir(), '/tmp'] : [];

  const writableRoots = [
    ...roots,
    ...(await Promise.all(roots.map((root) => canonicalPath(root)))),
  ];

  return fileEnvironment(env, (path, write) => {
    write ||= writing;

    if (item?.sandboxed) {
      const access = accessTo(rules, path);

      if (access === 'hidden') throw new FileAccessDenied(PRIVATE);

      if (write && access === 'read') throw new FileAccessDenied(READ_ONLY);
    }

    if (write && item?.readOnly) throw new FileAccessDenied(REVIEW_ONLY);

    if (write && folder && !writableRoots.some((root) => contains(root, path)))
      throw new FileAccessDenied(`Edits stay in the worktree, ${folder}.`);
  });
};

type Environment = NonNullable<ToolExecutionApi['env']>;

const FAILURES: Record<string, 'missing' | 'folder' | 'through a file' | 'denied'> = {
  not_found: 'missing',
  ENOENT: 'missing',
  is_directory: 'folder',
  EISDIR: 'folder',
  not_directory: 'through a file',
  ENOTDIR: 'through a file',
  permission_denied: 'denied',
  EACCES: 'denied',
  EPERM: 'denied',
};

// The file error, or the system one beneath it, that says why the path failed.
const failureOf = (error: unknown) => {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    const code = 'code' in cause && typeof cause.code === 'string' ? cause.code : '';

    if (FAILURES[code]) return FAILURES[code];
  }
};

const isFolder = async (env: Environment, path: string, context: Context) => {
  try {
    const info = await env.fileInfo(path, context);

    return info.ok && info.value.kind === 'directory';
  } catch {
    // A path the policy turns down keeps the error it failed with.
    return false;
  }
};

const listing = async (env: Environment, path: string, context: Context) => {
  const target = await env.absolutePath(path, context);

  if (!target.ok || !contains(env.cwd, target.value)) return 'ls in bash lists what it holds.';

  const folder = relative(env.cwd, target.value);

  return `find_files with \`${folder ? `${folder}/` : './'}\` as the query lists what it holds.`;
};

/**
 * What a model can act on when a file tool fails on its path, in place of the system's errno text.
 * Refusals pass through as they are, so a path the sandbox hides reads the same whether it exists.
 */
const explained = async (
  error: unknown,
  tool: string,
  path: unknown,
  env: Environment,
  context: Context,
) => {
  if (error instanceof FileAccessDenied || typeof path !== 'string') return error;

  const failure = failureOf(error) ?? ((await isFolder(env, path, context)) ? 'folder' : undefined);

  if (failure === 'missing')
    return new Error(
      `${path} doesn't exist. Relative paths start from ${env.cwd}, and find_files looks for a file there by name.${tool === 'edit' ? ' To make a new file, use write.' : ''}`,
    );

  if (failure === 'folder')
    return new Error(`${path} is a folder, not a file. ${await listing(env, path, context)}`);

  if (failure === 'through a file')
    return new Error(`Part of ${path} is a file, so nothing can be inside it.`);

  if (failure === 'denied')
    return new Error(`This machine's file permissions don't let Visor ${tool} ${path}.`);

  return error;
};

const guarded = <T extends ToolRegistration>(
  tool: T,
  { rules, onFileUse }: Pick<SandboxOptions, 'rules' | 'onFileUse'>,
): T => ({
  ...tool,
  execute: async (args, api, context) => {
    const path = typeof args === 'object' && args !== null && 'path' in args ? args.path : null;

    const env = await conversationEnvironment({
      api,
      context,
      rules,
      write: tool.name === 'write' || tool.name === 'edit',
    });

    const result = await tool.execute(args, { ...api, env }, context).catch(async (error) => {
      throw await explained(error, tool.name, path, env, context);
    });

    if (typeof path === 'string') await onFileUse?.(env.cwd, path, api, context);

    return result;
  },
});

// Photon loads with the first image read, so a large one is shrunk to fit rather than refused.
const photonImages = (): ImageProcessor => {
  const loading = memoPromise(
    () =>
      import('@earendil-works/pi-durable/images/node').then((module) =>
        module.createNodePhotonImages(),
      ),
    { cacheErrors: true },
  );

  return {
    prepare: async (bytes, mimeType, limits) => {
      return (await loading()).prepare(bytes, mimeType, limits);
    },
  };
};

/**
 * Pi's coding tools, with their reach trimmed in a sandboxed conversation: its commands run in the
 * machine's sandbox, which hides the rules' paths, and its file tools turn those paths down.
 */
export const createSandboxedCodingTools = ({
  rules,
  sandbox,
  prepareWorkspace,
  onFileUse,
}: SandboxOptions) => {
  const options = { rules, onFileUse };

  return defineExtension({
    name: 'coding-tools',
    tools: [
      guarded(createReadTool({ images: photonImages() }), options),
      guarded(createWriteTool(), options),
      guarded(createEditTool(), options),
      createBashTool({
        prepare: prepareShellExecution({ rules, sandbox, prepareWorkspace }),
      }),
    ],
  });
};

export const prepareShellExecution =
  ({ rules, sandbox, prepareWorkspace }: SandboxOptions) =>
  async (execution: BashExecution, api: ShellPreparationApi, context: Context) => {
    const { item } = await readOwnedItem(api, api.conversationId, context);

    if (!item?.sandboxed) {
      await prepareWorkspace?.(execution, api, context);

      return;
    }

    // Without a sandbox the shell could read every secret, so these commands stop instead.
    if (!sandbox) throw new Error(UNCONFINED);

    sandboxExecution(execution, sandbox, rules, item.readOnly);
  };
