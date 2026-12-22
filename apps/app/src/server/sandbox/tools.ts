import { tmpdir } from 'node:os';
import { relative } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import { defineExtension, section } from '@earendil-works/pi-durable';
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
import type { BashExecution } from '@earendil-works/pi-durable/tools';
import { contains } from '@visor/shared/profile/paths.node';
import * as z from 'zod/mini';

import { ANTIGRAVITY_OWNED, antigravityOwns } from '~/server/antigravity/owned-files';
import { councilMemberRule, ownWorktree } from '~/server/council/access';
import { canonicalPath, FileAccessDenied, fileEnvironment } from '~/server/files/access';
import type { Confinement } from '~/server/files/confinement';
import { imageProcessor } from '~/server/images/processor';
import type { DirectoryInstructionsNote } from '~/server/instructions/project-instructions';
import { vmExecution } from '~/server/vms/execution';
import { readOwnedItem } from '~/server/workflow/documents';
import { keepsToWorktree } from '~/server/workflow/guard';

import { asAnswer } from './nothing-found';

const NO_VM =
  "This chat runs sandboxed, and its commands run only in a VM, which it hasn't been given. Ask the owner to pick a VM for its cron.";

type ReadableOptions = {
  api: ToolExecutionApi;
  context: Context;
  confinement: Confinement;
  write?: boolean;
};

type SandboxOptions = {
  confinement: Confinement;
  prepareWorkspace?: (
    execution: BashExecution,
    api: ShellPreparationApi,
    context: Context,
  ) => void | Promise<void>;
  onFileUse?: DirectoryInstructionsNote;
};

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
  confinement,
  write: writing = false,
}: ReadableOptions) => {
  const { env } = api;

  if (!env) throw new Error('This conversation has no file environment.');

  const owned = await readOwnedItem(api, api.conversationId, context);
  const reach = confinement(owned.item);
  const directory = await editDirectory(api, owned, context);
  const roots = directory ? [directory, tmpdir(), '/tmp'] : [];

  const writableRoots = [...roots, ...roots.map((root) => canonicalPath(root))];

  return fileEnvironment(env, (path, write) => {
    write ||= writing;

    const refusal = reach(path, write);

    if (refusal) throw new FileAccessDenied(refusal);

    if (write && antigravityOwns(path)) throw new FileAccessDenied(ANTIGRAVITY_OWNED);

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

const PathArgsSchema = z.looseObject({ path: z.string() });

const firstName = (path: string) => path.split('/', 1)[0] ?? path;

// oxlint-disable-next-line visor/comments -- models copy the composer's mentions into tool paths
// Models pass a mention's `@src/a.ts` on as it is, while a name like `@types` really starts with `@`.
const withoutMention = async (env: Environment, path: string, context: Context) => {
  if (!path.startsWith('@')) return path;

  const named = path.slice(1);

  const exists = async (name: string) => {
    const found = await env.exists(name, context);

    return found.ok && found.value;
  };

  if (await exists(firstName(path))) return path;

  return named.startsWith('/') || (await exists(firstName(named))) ? named : path;
};

const guarded = <T extends ToolRegistration>(
  tool: T,
  { confinement, onFileUse }: Pick<SandboxOptions, 'confinement' | 'onFileUse'>,
): T => ({
  ...tool,
  execute: async (args, api, context) => {
    const given = PathArgsSchema.safeParse(args).data;

    const env = await conversationEnvironment({
      api,
      context,
      confinement,
      write: tool.name === 'write' || tool.name === 'edit',
    });

    const path = given && (await withoutMention(env, given.path, context));

    const result = await tool
      .execute(given ? { ...given, path } : args, { ...api, env }, context)
      .catch(async (error: unknown) => {
        throw await explained(error, tool.name, path, env, context);
      });

    if (typeof path === 'string') await onFileUse?.(env.cwd, path, api, context);

    return result;
  },
});

const answering = (tool: ReturnType<typeof createBashTool>): ReturnType<typeof createBashTool> => ({
  ...tool,
  execute: async (args, api, context) => {
    const result = await tool.execute(args, api, context);

    return result.kind === undefined ? asAnswer(args.command, result) : result;
  },
});

// oxlint-disable-next-line visor/comments -- Claude Code names its own process's directory, which subagents were then sent to
const workingDirectory = section<never>('cwd', ({ env }) =>
  env ? `Your working directory is ${env.cwd}, not any other you're told of.` : undefined,
);

export const createSandboxedCodingTools = ({
  confinement,
  prepareWorkspace,
  onFileUse,
}: SandboxOptions) => {
  const options = { confinement, onFileUse };

  return defineExtension({
    name: 'coding-tools',
    sections: [workingDirectory],
    tools: [
      guarded(createReadTool({ images: imageProcessor }), options),
      guarded(createWriteTool(), options),
      guarded(createEditTool(), options),
      answering(createBashTool({ prepare: prepareShellExecution({ prepareWorkspace }) })),
    ],
  });
};

export const prepareShellExecution =
  ({ prepareWorkspace }: Pick<SandboxOptions, 'prepareWorkspace'>) =>
  async (execution: BashExecution, api: ShellPreparationApi, context: Context) => {
    const { item } = await readOwnedItem(api, api.conversationId, context);

    if (!item?.sandboxed) {
      await prepareWorkspace?.(execution, api, context);

      return;
    }

    if (!item.vm) throw new Error(NO_VM);

    await vmExecution(execution, item.vm);
  };
