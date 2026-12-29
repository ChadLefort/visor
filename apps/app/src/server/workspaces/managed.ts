import { access, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation, ConversationId, Harness, Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { isChat, runsOffHost } from '@visor/shared/chats/ticket';
import type { TicketService, WorkspaceRuntime } from '@visor/shared/chats/ticket';
import type { ManagedEndpoint, ManagedService } from '@visor/shared/cli/managed-services';
import { ticketHost } from '@visor/shared/cli/managed-workspace';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { vmHolds } from '@visor/shared/vms/vm-holds';

import { worktreeDirectoryOf } from '~/server/chats/projects';
import { profilePaths } from '~/server/database/profile-paths';
import { captureGit } from '~/server/processes/git';
import { givenPaths } from '~/server/project-files/in-vm';
import { listWorktrees } from '~/server/repositories/worktrees';
import type { Config } from '~/server/runtime/config';
import { vmHere } from '~/server/runtime/vm-folder';
import type { listVms } from '~/server/vms/vm-cli';
import { BoardDoc, ItemDoc, WorkspaceDoc } from '~/server/workflow/documents';

import { removeFromCopy, requireSavedCopy } from './copy-worktree';
import { defaultBranch } from './git-policy';
import { managedCli, ManagedError } from './managed-cli';
import type { ManagedCli } from './managed-cli';
import { installPushHook } from './push-hook';
import { sharesWithVm } from './vm-worktrees';

const logger = getLogger(['visor', 'workspaces', 'managed']);

export const RUNTIME_NAMES: Record<WorkspaceRuntime, string> = {
  host: 'the host',
  vm: 'a VM',
};

type WorkspaceRequest = {
  key: string;
  sourceRepo: string;
  branch: string;
  startedOn?: string;
  services: string[];
};

// oxlint-disable-next-line visor/comments -- storage buckets and the like may allow only localhost
// A proxy name is also served at localhost.
const endpoints = (services: ManagedEndpoint[], catalog: ManagedService[]): TicketService[] =>
  services.map(({ service, origin, port }) => {
    const kind = catalog.find(({ id }) => id === service)?.kind;

    return {
      service,
      origin,
      ...(kind ? { kind } : {}),
      ...(new URL(origin).hostname.endsWith('.localhost')
        ? { local: `http://localhost:${port}` }
        : {}),
    };
  });

const gitOutput = async (cwd: string, args: string[]) => {
  const result = await captureGit(args, { cwd, timeout: 5000 }).catch(() => undefined);

  return result?.ok ? result.stdout.trim() : undefined;
};

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

// oxlint-disable-next-line visor/comments
// visor keeps a worktree's managed state in its Git directory, so without one the CLI can't find or stop anything.
const isWorktree = async (path: string) => {
  const directory = await stat(path).then(
    (info) => info.isDirectory(),
    () => false,
  );

  if (!directory) return false;

  const result = await captureGit(['rev-parse', '--absolute-git-dir'], {
    cwd: path,
    timeout: 5000,
  }).catch(() => undefined);

  return !result?.code || result.signal !== null;
};

const commonDir = (cwd: string) =>
  gitOutput(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']);

const worktreeName = async (root: string, sourceRepo: string, branch: string) => {
  const repository = await commonDir(sourceRepo);

  for (let attempt = 1; ; attempt += 1) {
    const name = attempt === 1 ? branch : `${branch}-${attempt}`;
    const path = join(root, name);

    if (!(await exists(path))) return name;

    const [common, head] = await Promise.all([
      commonDir(path),
      gitOutput(path, ['rev-parse', '--abbrev-ref', 'HEAD']),
    ]);

    if (repository && common === repository && head === branch) return name;
  }
};

type WorkspaceOptions = {
  config: Config;
  settings: () => Promise<SettingsValues>;
  harness: () => Harness;
  root: () => Conversation;
  cliFor?: (sourceRepo: string) => ManagedCli;
  vmFolder?: string;
  vms: typeof listVms;
};

type ManagedState = {
  options: WorkspaceOptions;
  started: Set<ConversationId>;
  starting: Set<Promise<unknown>>;
  unstopped: Set<ConversationId>;
};

const cliFor = (options: WorkspaceOptions, sourceRepo: string) =>
  options.cliFor?.(sourceRepo) ?? managedCli();

const commit = (options: WorkspaceOptions, change: (tx: Tx) => Promise<void>) =>
  options.harness().commit(change, BACKGROUND_CONTEXT);

const setServices = (options: WorkspaceOptions, owner: ConversationId, services: TicketService[]) =>
  commit(options, async (tx) => {
    const { item } = await tx.doc(ItemDoc, owner);

    if (!item) return;

    if (services.length) item.services = services;
    else {
      delete item.services;
      delete item.phone;
    }

    item.updatedAt = new Date().toISOString();
  });

const listServices = async (options: WorkspaceOptions, sourceRepo: string, context: Context) =>
  (await cliFor(options, sourceRepo).services(sourceRepo, context.abortSignal)).map(
    ({ id, kind, dependencies }) => ({ id, kind, dependencies }),
  );

const unclaim = (options: WorkspaceOptions, owner: ConversationId) =>
  commit(options, async (tx) => {
    const doc = await tx.doc(WorkspaceDoc, owner);

    delete doc.workspace;
    delete doc.branch;
    delete doc.baseCommit;
    delete doc.mode;
  });

const startServices = async (state: ManagedState, owner: ConversationId, context: Context) => {
  const { options } = state;
  const doc = await options.harness().snapshot(WorkspaceDoc, owner, context);

  if (!doc?.sourceRepo || !doc.workspace || !doc.services?.length) {
    return { services: [], notes: [] };
  }

  const cli = cliFor(options, doc.sourceRepo);
  const catalog = await cli.services(doc.workspace, context.abortSignal);
  const offered = (service: string) => catalog.some(({ id }) => id === service);
  const wanted = doc.services.filter(offered);

  if (wanted.length < doc.services.length) {
    await commit(options, async (tx) => {
      const { item } = await tx.doc(ItemDoc, owner);
      const running = new Set(item?.services?.map(({ service }) => service));
      const stored = await tx.doc(WorkspaceDoc, owner);

      stored.services = stored.services?.filter(
        (service) => offered(service) || running.has(service),
      );
    });
  }

  if (!wanted.length) return { services: [], notes: [] };

  const { managedPortRange: portRange } = await options.settings();

  state.started.add(owner);

  const result = await cli.start(
    { workspace: doc.workspace, services: wanted, mode: doc.mode ?? 'host', portRange },
    context.abortSignal,
  );

  const services = endpoints(result.services, catalog);

  await setServices(options, owner, services);

  return { services, notes: result.notes ?? [] };
};

const phone = async (
  state: ManagedState,
  owner: ConversationId,
  service: string,
  context: Context,
) => {
  const { options } = state;
  const doc = await options.harness().snapshot(WorkspaceDoc, owner, context);

  if (!doc?.sourceRepo || !doc.workspace || !doc.branch) {
    throw new ManagedError('Prepare a host worktree before opening a client on your phone.');
  }

  const cli = cliFor(options, doc.sourceRepo);

  state.started.add(owner);

  const result = await cli.phone(doc.workspace, service, context.abortSignal);

  await commit(options, async (tx) => {
    const { item } = await tx.doc(ItemDoc, owner);

    if (!item) return;

    item.phone = [
      ...(item.phone ?? []).filter((entry) => entry.service !== result.service),
      { service: result.service, urls: result.urls },
    ];
    item.updatedAt = new Date().toISOString();
  });

  return result;
};

// Symlinked directories, like macOS's /tmp, name one worktree two ways.
const canonical = (path: string) => realpath(path).catch(() => resolve(path));

const worktreeHolder = async (
  options: WorkspaceOptions,
  owner: ConversationId,
  directory: string,
  context: Context,
) => {
  const harness = options.harness();
  const target = await canonical(directory);
  const tickets = (await harness.snapshot(BoardDoc, options.root().id, context))?.tickets ?? {};

  const holders = await Promise.all(
    Object.entries(tickets)
      .filter(([, id]) => id !== owner)
      .map(async ([key, id]) => {
        const workspace = (await harness.snapshot(WorkspaceDoc, id, context))?.workspace;

        if (!workspace || (await canonical(workspace)) !== target) return undefined;

        const item = (await harness.snapshot(ItemDoc, id, context))?.item;

        return item && isChat(item) ? `the chat “${item.summary}”` : key;
      }),
  );

  return holders.find(Boolean);
};

// Sharing a checkout would mix two items' files, and removing one would stop the other's servers.
const refuseHeld = async (
  options: WorkspaceOptions,
  owner: ConversationId,
  directory: string,
  branch: string,
  context: Context,
) => {
  const holder = await worktreeHolder(options, owner, directory, context);

  if (holder) {
    throw new ManagedError(
      `${holder} already has ${branch} checked out in its worktree. Pick another branch, or remove ${holder} first.`,
    );
  }
};

const removeUnfinished = async (
  options: WorkspaceOptions,
  owner: ConversationId,
  target: string,
  context: Context,
) => {
  const claimed = await options.harness().snapshot(WorkspaceDoc, owner, context);

  if (!claimed?.workspace || claimed.branch || !claimed.sourceRepo) return;

  const item = (await options.harness().snapshot(ItemDoc, owner, context))?.item;

  if (
    (claimed.mode ?? 'host') === (item?.workspaceRuntime ?? 'host') &&
    (await canonical(claimed.workspace)) === (await canonical(target))
  ) {
    return;
  }

  const cli = cliFor(options, claimed.sourceRepo);
  const action = runsOffHost(claimed.mode) ? cli.remove : cli.stop;

  try {
    await action(claimed.workspace, context.abortSignal);
  } catch (error) {
    // A deleted checkout, or one cut off from its repository, leaves the CLI nothing to find.
    if (await isWorktree(claimed.workspace)) throw error;
  }
};

const copyInput = async (sourceRepo: string, workspace: string) => {
  if (!vmHere()?.copy) return { files: [] };

  const found = await defaultBranch(sourceRepo);
  const base = found && `origin/${found.name}`;

  const sent =
    base &&
    (await gitOutput(sourceRepo, ['rev-parse', '--verify', '--quiet', `refs/remotes/${base}`]));

  return {
    files: (await exists(workspace)) ? [] : await givenPaths(sourceRepo),
    ...(sent ? { base } : {}),
  };
};

const prepareInput = async (
  options: WorkspaceOptions,
  owner: ConversationId,
  request: WorkspaceRequest,
  context: Context,
  checkedOut?: string,
) => {
  const settings = await options.settings();

  const root = checkedOut
    ? dirname(checkedOut)
    : await worktreeDirectoryOf(options.harness(), options.root(), context, request.sourceRepo);

  const name = checkedOut
    ? basename(checkedOut)
    : await worktreeName(root, request.sourceRepo, request.branch);

  await refuseHeld(options, owner, join(root, name), request.branch, context);
  await removeUnfinished(options, owner, join(root, name), context);

  const { files, base } = await copyInput(request.sourceRepo, join(root, name));

  return options.harness().commit(async (tx) => {
    const { item } = await tx.doc(ItemDoc, owner);

    if (!item) throw new ManagedError('This workspace has no item.');

    const existing = await tx.doc(WorkspaceDoc, owner);

    const mode =
      existing.workspace && existing.branch
        ? (existing.mode ?? 'host')
        : (item.workspaceRuntime ?? 'host');

    // oxlint-disable-next-line visor/comments -- devvm mounts one folder per VM
    // A VM only sees its own folder, so a worktree outside it gets a VM of its own.
    if (item.vm && !vmHolds(item.vm, root)) delete item.vm;

    Object.assign(existing, {
      sourceRepo: request.sourceRepo,
      workspace: join(root, name),
      mode,
      services: request.services,
    });

    return {
      sourceRepo: request.sourceRepo,
      root,
      name,
      branch: request.branch,
      ...(base ? { base } : {}),
      setupFiles: [...new Set([...(settings.managedSetupFiles ?? []), ...files])],
      // oxlint-disable-next-line visor/comments -- the visor CLI refuses to rename a worktree's existing host
      // A worktree that's already checked out keeps the name its dev servers answer at.
      host: checkedOut ? undefined : ticketHost(item),
      mode,
      ...(mode === 'vm' && item.vm ? { vm: item.vm } : {}),
    };
  }, context);
};

const abandon = async (
  state: ManagedState,
  owner: ConversationId,
  input: Awaited<ReturnType<typeof prepareInput>>,
  error: unknown,
  context: Context,
): Promise<never> => {
  if (runsOffHost(input.mode)) {
    const workspace = join(input.root, input.name);
    const cli = cliFor(state.options, input.sourceRepo);

    const removed = await cli.remove(workspace, context.abortSignal).then(
      () => true,
      async () => !(await isWorktree(workspace)),
    );

    if (!removed) throw error;

    state.started.delete(owner);
  }

  await unclaim(state.options, owner);

  throw error;
};

const setHooks = async (options: WorkspaceOptions, worktree: string, mode?: WorkspaceRuntime) =>
  installPushHook(worktree, {
    passes: profilePaths(options.config.database).pushPasses,
    inVm: runsOffHost(mode) || (await sharesWithVm(worktree, options.vms)),
  });

const createWorktree = async (
  state: ManagedState,
  owner: ConversationId,
  request: WorkspaceRequest,
  progress: (step: string) => void,
  context: Context,
  checkedOut?: string,
) => {
  const { options } = state;
  const input = await prepareInput(options, owner, request, context, checkedOut);
  const mode = input.mode;

  // Prepare can start infrastructure before returning, so even a failed prepare needs cleanup.
  if (runsOffHost(mode)) state.started.add(owner);

  progress('Creating the worktree and installing dependencies');

  const cli = cliFor(options, request.sourceRepo);

  const prepared = await cli
    .prepare(input, context.abortSignal)
    .catch((error: unknown) => abandon(state, owner, input, error, context));

  await setHooks(options, prepared.workspace, mode);
  await commit(options, async (tx) => {
    Object.assign(await tx.doc(WorkspaceDoc, owner), {
      sourceRepo: request.sourceRepo,
      workspace: prepared.workspace,
      branch: prepared.branch,
      baseCommit: prepared.baseCommit,
      services: request.services,
      mode,
    });
  });

  if (request.services.length) progress('Starting dev servers');

  const started = await startServices(state, owner, context);

  return { workspace: prepared.workspace, branch: prepared.branch, mode, ...started };
};

const chooseBranch = async (
  { options: { vmFolder } }: ManagedState,
  { sourceRepo, branch, startedOn }: WorkspaceRequest,
) => {
  const worktrees = await listWorktrees(sourceRepo, { vmFolder });
  const holding = (name?: string) => worktrees.find((item) => item.branch === name)?.path;
  const stays = vmFolder && startedOn && !holding(branch) && holding(startedOn);
  const chosen = stays ? startedOn : branch;

  return { branch: chosen, checkedOut: holding(chosen) };
};

const prepare = async (
  state: ManagedState,
  owner: ConversationId,
  asked: WorkspaceRequest,
  progress: (step: string) => void,
  context: Context,
) => {
  const existing = await state.options.harness().snapshot(WorkspaceDoc, owner, context);

  const live =
    existing?.workspace && (await isWorktree(existing.workspace)) ? existing.workspace : undefined;

  // oxlint-disable-next-line visor/comments -- git refuses to check a branch out in a second worktree
  // A branch already checked out, in a worktree Visor made or one made by hand, is where work moves.
  const { branch, checkedOut } = await chooseBranch(state, asked);
  const request = { ...asked, branch };

  const moving =
    checkedOut !== undefined &&
    (!live || (await canonical(checkedOut)) !== (await canonical(live)));

  if (moving && live) {
    await refuseHeld(state.options, owner, checkedOut, request.branch, context);

    if (existing?.mode && runsOffHost(existing.mode)) {
      throw new ManagedError(
        `This conversation's worktree runs in ${RUNTIME_NAMES[existing.mode]}, so it can't move to ${checkedOut}. Remove it first.`,
      );
    }

    await stop(state, owner, context);
  }

  if (!live || moving || !existing?.branch) {
    if (existing?.workspace && existing.branch) {
      state.started.delete(owner);
      await unclaim(state.options, owner);
    }

    return createWorktree(state, owner, request, progress, context, checkedOut);
  }

  await setHooks(state.options, live, existing.mode);

  if (request.services.length) {
    await commit(state.options, async (tx) => {
      (await tx.doc(WorkspaceDoc, owner)).services = request.services;
    });
    progress('Starting dev servers');
  }

  return {
    workspace: live,
    branch: existing.branch,
    mode: existing.mode ?? 'host',
    ...(await startServices(state, owner, context)),
  };
};

const stopReason = (error: unknown) => {
  if (error instanceof ManagedError && error.failure === 'timeout') {
    return "The visor CLI didn't answer in time.";
  }

  if (!(error instanceof ManagedError) || error.failure !== 'refused') {
    return "Visor couldn't run the visor CLI.";
  }

  const line = error.message.split('\n')[0]?.trim() ?? '';

  // An older visor passes on a failed command's own output, which isn't written for the owner.
  if (!line || line.startsWith('Command failed')) return "The visor CLI couldn't stop them.";

  return /[.!?]$/.test(line) ? line : `${line}.`;
};

const STOP_FAILURES: Record<WorkspaceRuntime, { what: string; next: string }> = {
  host: {
    what: 'stop the dev servers in',
    next: 'They may still be running: run visor ports to list them and visor kill with a port to stop one.',
  },
  vm: {
    what: 'clean up the VM for',
    next: 'Its dev servers or VM may still be running: run visor ports and devvm ls to list them.',
  },
};

const stopFailure = (workspace: string, mode: WorkspaceRuntime, error: unknown) => {
  const { what, next } = STOP_FAILURES[mode];

  return `Visor couldn't ${what} ${workspace}. ${stopReason(error)} ${next} Try again to remove it anyway.`;
};

const stopServices = async (
  state: ManagedState,
  owner: ConversationId,
  doc: { sourceRepo: string; workspace: string; mode?: WorkspaceRuntime | undefined },
  remove: boolean,
  context: Context,
) => {
  const cli = cliFor(state.options, doc.sourceRepo);
  const action = remove && runsOffHost(doc.mode) ? cli.remove : cli.stop;

  try {
    await action(doc.workspace, context.abortSignal);
  } catch (error) {
    if (!remove) throw error;

    if (!state.unstopped.has(owner)) {
      state.unstopped.add(owner);
      throw new ManagedError(stopFailure(doc.workspace, doc.mode ?? 'host', error));
    }

    logger.warning('Removed an item whose services could not be stopped.');
  }

  state.unstopped.delete(owner);
};

const stop = async (
  state: ManagedState,
  owner: ConversationId,
  context: Context,
  remove = false,
) => {
  const { options } = state;
  const doc = await options.harness().snapshot(WorkspaceDoc, owner, context);

  state.started.delete(owner);

  if (!doc?.sourceRepo || !doc.workspace) return;

  if (!doc.services?.length && !runsOffHost(doc.mode)) {
    const item = (await options.harness().snapshot(ItemDoc, owner, context))?.item;

    if (!item?.phone?.length) return;
  }

  if (await isWorktree(doc.workspace)) {
    await stopServices(
      state,
      owner,
      { sourceRepo: doc.sourceRepo, workspace: doc.workspace, mode: doc.mode },
      remove,
      context,
    );
  }

  await setServices(options, owner, []);
};

const tracked = <T>(state: ManagedState, starting: Promise<T>) => {
  state.starting.add(starting);

  return starting.finally(() => state.starting.delete(starting));
};

export const createWorkspaces = (options: WorkspaceOptions) => {
  const state: ManagedState = {
    options,
    started: new Set<ConversationId>(),
    starting: new Set<Promise<unknown>>(),
    unstopped: new Set<ConversationId>(),
  };

  return {
    listServices: (sourceRepo: string, context: Context) =>
      listServices(options, sourceRepo, context),
    prepare: (
      owner: ConversationId,
      request: WorkspaceRequest,
      progress: (step: string) => void,
      context: Context,
    ) => tracked(state, prepare(state, owner, request, progress, context)),
    startServices: (owner: ConversationId, context: Context) =>
      tracked(state, startServices(state, owner, context)),
    phone: (owner: ConversationId, service: string, context: Context) =>
      tracked(state, phone(state, owner, service, context)),
    stop: (owner: ConversationId, context: Context) => stop(state, owner, context),
    requireSaved: async (owner: ConversationId, context: Context) =>
      requireSavedCopy((await options.harness().snapshot(WorkspaceDoc, owner, context)) ?? {}),
    remove: async (owner: ConversationId, context: Context) => {
      await stop(state, owner, context, true);
      await removeFromCopy((await options.harness().snapshot(WorkspaceDoc, owner, context)) ?? {});
    },
    close: async () => {
      await Promise.allSettled(state.starting);
      await Promise.allSettled(
        [...state.started].map((owner) => stop(state, owner, BACKGROUND_CONTEXT)),
      );
    },
  };
};

export type Workspaces = ReturnType<typeof createWorkspaces>;
