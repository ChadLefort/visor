import { defineDoc, defineTask } from '@earendil-works/pi-durable';
import { PENDING_MARK } from '@visor/shared/link/linked-runs';
import type { LinkedRunReply, LinkedRunRequest } from '@visor/shared/link/linked-runs';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { checkOwnerDirectory } from '~/server/directories/owner-directories';
import type { DirectoryRules } from '~/server/directories/owner-directories';
import { abortTask, ensureTask } from '~/server/runtime/harness';

import { repositoryAddress } from './clone';
import type { CloneRepository, createCloner } from './clone';
import { carryBranch, plainReason } from './peer-carry';
import type { PeerRunDependencies } from './peer-runs';

export type Peer = { url: string; name: string };

type StartRequest = Extract<LinkedRunRequest, { action: 'start' }>;

type PendingStart = {
  repository: string;
  attempt?: string;
  task?: string;
  failed?: string;
  cancelled?: true;
};

const calledOff = (pending: PendingStart | undefined, attempt: string | undefined) =>
  !pending || pending.cancelled || pending.attempt !== attempt;

export const PeerStartsDoc = defineDoc<{ clones: Record<string, PendingStart> }>({
  kind: 'durable.peer-clones',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ clones: {} }),
});

export type CloneDependencies = PeerRunDependencies & {
  clone: CloneRepository;
  directoryRules: () => DirectoryRules;
  addProject: (path: string) => Promise<unknown>;
};

type Starter = {
  start: (caller: Peer, request: StartRequest, project?: string) => Promise<LinkedRunReply>;
  stop: (key: string) => Promise<void>;
};

const pendingLook = (request: StartRequest, cloning: boolean) => ({
  state: 'working' as const,
  note: cloning
    ? `Cloning ${request.repository} here before the run starts.`
    : `Bringing ${request.carry?.branch ?? 'its branch'} here before the run starts.`,
  mark: `${PENDING_MARK}${request.repository ?? ''}`,
});

const CANCELLED = { state: 'stopped' as const, mark: 'cancelled' };

type StartInput = { key: string; caller: Peer; request: StartRequest };

const startsStore = (dependencies: CloneDependencies) => {
  const root = () => dependencies.root();

  return {
    read: async (key: string) =>
      (await dependencies.harness().snapshot(PeerStartsDoc, root().id, dependencies.context))
        ?.clones[key],
    note: (key: string, change: (clones: Record<string, PendingStart>) => void) =>
      root().commit(async (tx) => {
        change((await tx.doc(PeerStartsDoc, root().id)).clones);
      }, dependencies.context),
  };
};

type StartsStore = ReturnType<typeof startsStore>;

type Preparing = {
  dependencies: CloneDependencies;
  store: StartsStore;
  starter: Starter;
  cloneOnce: CloneOnce;
};

export type CloneOnce = ReturnType<typeof createCloner>;

export const checkout = async (
  dependencies: CloneDependencies,
  cloneOnce: CloneOnce,
  identity: string,
) =>
  (await dependencies.projectFor(identity)) ??
  cloneOnce({
    identity,
    cloneFolder: (await dependencies.readSettings()).cloneFolder ?? '',
    rules: dependencies.directoryRules(),
    clone: dependencies.clone,
    addProject: dependencies.addProject,
  });

const prepareThenStart = async (preparing: Preparing, { key, caller, request }: StartInput) => {
  const { dependencies, store, starter } = preparing;
  let project: string | undefined;

  try {
    project = request.repository
      ? await checkout(dependencies, preparing.cloneOnce, request.repository)
      : undefined;
  } catch (error) {
    const { cloneFolder: cloneDirectory } = await dependencies.readSettings();

    return `Cloning failed: ${plainReason(error, [cloneDirectory])}`;
  }

  // Called off while it cloned: nothing lands and nothing starts.
  if (calledOff(await store.read(key), request.attempt)) return undefined;

  const carried = project && (await carryBranch(dependencies, caller, request, project));

  if (carried) return carried;

  if (calledOff(await store.read(key), request.attempt)) return undefined;

  const started = await starter.start(caller, request, project).catch((error: unknown) => ({
    refused: `The run didn't start: ${plainReason(error, [project])}`,
  }));

  // Stopped while it started: it stops at once rather than run with nothing watching it.
  if (calledOff(await store.read(key), request.attempt)) await starter.stop(key);

  return 'refused' in started ? started.refused : undefined;
};

export const cloneRefusal = async (dependencies: CloneDependencies, repository: string) => {
  if (!(await dependencies.readSettings()).cloneFolder) {
    return `There's no checkout of ${repository} here, and no clone directory is set in Settings to clone it into. Add it as a project here, or set a clone directory, then start the run again.`;
  }

  return repositoryAddress(repository) ? undefined : `${repository} isn't an address Visor clones.`;
};

const pendingReply = (key: string, pending: PendingStart): LinkedRunReply => {
  if (pending.failed) return { refused: pending.failed };

  const look = pending.cancelled
    ? CANCELLED
    : {
        state: 'working' as const,
        note: 'Getting ready to start here.',
        mark: `${PENDING_MARK}${pending.repository}`,
      };

  return { key, look };
};

const startTask = (preparing: Preparing) =>
  defineTask<StartInput, { phase: 'start' }, string>({
    name: 'durable.peer-clone',
    version: 2,
    initial: () => ({ phase: 'start' }),
    phases: {
      start: async ({ input }, runtime, context) => {
        const { store } = preparing;

        const { attempt } = input.request;

        const failed = calledOff(await store.read(input.key), attempt)
          ? undefined
          : await prepareThenStart(preparing, input);

        await store.note(input.key, (clones) => {
          // A try that was called off, or replaced, leaves the record to what came after it.
          if (calledOff(clones[input.key], attempt)) return;

          const pending = clones[input.key];

          // It keeps its try, so the same try asked again hears it failed.
          if (failed && pending) clones[input.key] = { ...pending, failed };
          else delete clones[input.key];
        });

        return runtime.commit(
          () =>
            ({ status: 'terminal', outcome: { status: 'completed', result: 'started' } }) as const,
          context,
        );
      },
    },
    abort: abortTask,
  });

export const createPeerStarts = (
  dependencies: CloneDependencies,
  starter: Starter,
  cloneOnce: CloneOnce,
) => {
  const root = () => dependencies.root();
  const store = startsStore(dependencies);
  const { read, note } = store;
  const task = startTask({ dependencies, store, starter, cloneOnce });

  return {
    task,
    begin: async (
      key: string,
      caller: Peer,
      request: StartRequest,
      cloning: boolean,
    ): Promise<LinkedRunReply> => {
      const repository = request.repository ?? '';
      const refused = cloning ? await cloneRefusal(dependencies, repository) : undefined;
      let reply: LinkedRunReply = refused
        ? { refused }
        : { key, look: pendingLook(request, cloning) };

      // Read and decided in one commit, so a stop landing meanwhile is never written over.
      await root().commit(async (tx) => {
        const { clones } = await tx.doc(PeerStartsDoc, root().id);
        const earlier = clones[key];
        const again = earlier?.attempt === request.attempt;

        // The same try asked again after it failed or was called off says so. A new try starts over.
        if (earlier && again && (earlier.failed || earlier.cancelled)) {
          reply = pendingReply(key, earlier);

          return;
        }

        if (refused) return;

        // A new try gets a task of its own; the earlier one's sees it was replaced and stops.
        const current = again ? earlier?.task : undefined;
        const started = await ensureTask(tx, current, task, { key, caller, request });
        const running = started ?? current;

        clones[key] = {
          repository,
          ...(request.attempt ? { attempt: request.attempt } : {}),
          ...(running ? { task: running } : {}),
        };
      }, dependencies.context);

      return reply;
    },
    replay: async (key: string, attempt: string | undefined) => {
      const earlier = await read(key);

      return earlier && earlier.attempt === attempt && (earlier.failed || earlier.cancelled)
        ? pendingReply(key, earlier)
        : undefined;
    },
    lookFor: async (key: string): Promise<LinkedRunReply | undefined> => {
      const pending = await read(key);

      return pending && pendingReply(key, pending);
    },
    cancel: async (key: string, attempt: string | undefined) => {
      let known = false;

      await note(key, (clones) => {
        const pending = clones[key];

        // A late stop meant for an earlier try leaves a newer one be.
        if (pending && pending.attempt !== attempt) {
          known = true;

          return;
        }

        // A stop that arrives before its start leaves the try called off, so the start that
        // follows is refused. A sender that names no try is answered as before.
        if (!pending && !attempt) return;

        known = true;
        clones[key] = {
          ...(pending ?? { repository: '' }),
          ...(attempt ? { attempt } : {}),
          cancelled: true,
        };
      });

      return known;
    },
  };
};

export type PeerStarts = ReturnType<typeof createPeerStarts>;

export const repositoryAnswer = async (dependencies: CloneDependencies, repository: string) => {
  const has = Boolean(await dependencies.projectFor(repository));
  const { cloneFolder: cloneDirectory } = await dependencies.readSettings();

  // oxlint-disable-next-line visor/comments
  // The clone directory has to pass the rules a project directory does, or nothing clones there.
  const allowed =
    cloneDirectory &&
    (await checkOwnerDirectory(cloneDirectory, dependencies.directoryRules()).then(
      () => true,
      () => false,
    ));

  return { has, canClone: Boolean(allowed) && Boolean(repositoryAddress(repository)) };
};
