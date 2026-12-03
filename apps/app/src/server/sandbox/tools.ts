import { tmpdir } from 'node:os';
import { relative } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import { defineExtension } from '@earendil-works/pi-durable';
import type {
  ConversationId,
  ToolExecutionApi,
  ToolRegistration,
} from '@earendil-works/pi-durable';
import {
  createBashTool,
  createEditTool,
  createReadTool,
  createWriteTool,
} from '@earendil-works/pi-durable/tools';
import type { BashExecution, ImageProcessor } from '@earendil-works/pi-durable/tools';
import { contains } from '@visor/shared/profile/paths.node';
import * as z from 'zod/mini';

import { memoPromise } from '~/server/cache/promises';
import { councilMemberRule, ownWorktree } from '~/server/council/access';
import { canonicalPath, FileAccessDenied, fileEnvironment } from '~/server/files/access';
import type { DirectoryInstructionsNote } from '~/server/instructions/project-instructions';
import { readOwnedItem } from '~/server/workflow/documents';
import { keepsToWorktree } from '~/server/workflow/guard';

import { accessTo, ownedPath } from './rules';
import type { SandboxRule } from './rules';
import { sandboxExecution } from './shell';
import type { Sandbox } from './shell';

const PRIVATE = "That's private to the app: no conversation can read or change it.";

// Scripts run outside the sandbox with their secrets, memory is every chat's own notes, and the app
// loads what Pi's settings name, so all three stay the owner's to write.
const READ_ONLY =
  "A sandboxed chat can read the owner's scripts, memory and Pi settings, not change them. Write in this chat's own directory and ask the owner to move it.";

const ANTIGRAVITY =
  "That's Antigravity's own runtime or sign-in, which Google's terms keep other software from changing.";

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
  sandbox: Sandbox | null;
  prepareWorkspace?: (
    execution: BashExecution,
    api: ShellPreparationApi,
    context: Context,
  ) => void | Promise<void>;
  onFileUse?: DirectoryInstructionsNote;
};

// A memory review reads its project to check entries against it, and changes nothing there.
const REVIEW_ONLY = 'A memory review only reads. Report what you found in your reply.';

export type ShellPreparationApi = Pick<
  ToolExecutionApi,
  'snapshot' | 'snapshotAsOf' | 'conversationId'
>;

export const sandboxedConversation = async (api: ShellPreparationApi, context: Context) =>
  (await readOwnedItem(api, api.conversationId, context)).item?.sandboxed === true;

const workerWorktree = async (api: ToolExecutionApi, owner: ConversationId, context: Context) => {
  if (owner === api.conversationId) return undefined;

  return ownWorktree(await councilMemberRule(api, owner, api.conversationId, context));
};

// oxlint-disable-next-line visor/comments
// The one directory outside temp that a conversation's edits stay in, when they stay in one: a
// council worker's own worktree, or the worktree of staged work and guarded chats.
const editDirectory = async (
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
  const directory = await editDirectory(api, owned, context);
  const roots = directory ? [directory, tmpdir(), '/tmp'] : [];

  const writableRoots = [...roots, ...roots.map((root) => canonicalPath(root))];

  return fileEnvironment(env, (path, write) => {
    write ||= writing;

    if (item?.sandboxed) {
      const access = accessTo(rules, path);

      if (access === 'hidden') throw new FileAccessDenied(PRIVATE);

      if (write && access === 'read') throw new FileAccessDenied(READ_ONLY);
    }

    if (write && ownedPath(rules, path)) throw new FileAccessDenied(ANTIGRAVITY);

    if (write && item?.readOnly) throw new FileAccessDenied(REVIEW_ONLY);

    if (write && directory && !writableRoots.some((root) => contains(root, path))) {
      throw new FileAccessDenied(`Edits stay in the worktree, ${directory}.`);
    }
  });
};

type Environment = NonNullable<ToolExecutionApi['env']>;

const FAILURES: Record<string, 'missing' | 'directory' | 'through a file' | 'denied'> = {
  not_found: 'missing',
  ENOENT: 'missing',
  is_directory: 'directory',
  EISDIR: 'directory',
  not_directory: 'through a file',
  ENOTDIR: 'through a file',
  permission_denied: 'denied',
  EACCES: 'denied',
  EPERM: 'denied',
};

const failureOf = (error: unknown) => {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    const code = 'code' in cause && typeof cause.code === 'string' ? cause.code : '';

    if (FAILURES[code]) return FAILURES[code];
  }
};

const isDirectory = async (env: Environment, path: string, context: Context) => {
  try {
    const info = await env.fileInfo(path, context);

    return info.ok && info.value.kind === 'directory';
  } catch {
    return false;
  }
};

const listing = async (env: Environment, path: string, context: Context) => {
  const target = await env.absolutePath(path, context);

  if (!target.ok || !contains(env.cwd, target.value)) return 'ls in bash lists what it holds.';

  const directory = relative(env.cwd, target.value);

  return `find_files with \`${directory ? `${directory}/` : './'}\` as the query lists what it holds.`;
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

  const failure =
    failureOf(error) ?? ((await isDirectory(env, path, context)) ? 'directory' : undefined);

  if (failure === 'missing') {
    return new Error(
      `${path} doesn't exist. Relative paths start from ${env.cwd}, and find_files looks for a file there by name.${tool === 'edit' ? ' To make a new file, use write.' : ''}`,
    );
  }

  if (failure === 'directory') {
    return new Error(`${path} is a directory, not a file. ${await listing(env, path, context)}`);
  }

  if (failure === 'through a file') {
    return new Error(`Part of ${path} is a file, so nothing can be inside it.`);
  }

  if (failure === 'denied') {
    return new Error(`This machine's file permissions don't let Visor ${tool} ${path}.`);
  }

  return error;
};

const PathArgsSchema = z.object({ path: z.string() });

const guarded = <T extends ToolRegistration>(
  tool: T,
  { rules, onFileUse }: Pick<SandboxOptions, 'rules' | 'onFileUse'>,
): T => ({
  ...tool,
  execute: async (args, api, context) => {
    const path = PathArgsSchema.safeParse(args).data?.path;

    const env = await conversationEnvironment({
      api,
      context,
      rules,
      write: tool.name === 'write' || tool.name === 'edit',
    });

    const result = await tool
      .execute(args, { ...api, env }, context)
      .catch(async (error: unknown) => {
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
