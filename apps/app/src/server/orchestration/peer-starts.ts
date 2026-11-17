import type { Context } from '@earendil-works/chord/context';
import { type Conversation, defineDoc, defineTask, type Harness } from '@earendil-works/pi-durable';
import type { LinkMember } from '@visor/shared/link';
import {
  type LinkedRunReply,
  type LinkedRunRequest,
  PENDING_MARK,
} from '@visor/shared/linked-runs';
import type { SettingsValues } from '@visor/shared/settings';
import type { AgentSettings, ModelChoice } from '@visor/shared/types';

import type { OwnerPrincipal } from '@/server/auth/principal';
import type { StartChat } from '@/server/chats/start-chat-tool';
import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import { checkOwnerFolder, type FolderRules } from '@/server/folders/owner-folders';
import { abortTask, ensureTask } from '@/server/runtime/harness';
import type { Engine } from '@/server/workflow/engine';

import { type CloneRepository, createCloner, repositoryAddress } from './clone';
import { carryBranch, type FetchBundle, plainReason } from './peer-carry';
import type { Peer } from './remote-runs';
import type { RunRead } from './run-report';

type StartRequest = Extract<LinkedRunRequest, { action: 'start' }>;

/**
 * A run another instance started that can't start within the call: it waits on a clone, or on the
 * branch it carries on from. Kept by the run's key here until it starts, fails or is called off.
 */
type PendingStart = {
  repository: string;
  /** The caller's try at starting it, which only that try's own requests answer for. */
  attempt?: string;
  task?: string;
  failed?: string;
  cancelled?: true;
};

// Whether this try is over before the run starts: stopped, released, or replaced by a newer try.
const calledOff = (pending: PendingStart | undefined, attempt: string | undefined) =>
  !pending || pending.cancelled || pending.attempt !== attempt;

/** The starts runs wait on, on the root conversation. */
export const PeerStartsDoc = defineDoc<{ clones: Record<string, PendingStart> }>({
  kind: 'durable.peer-clones',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ clones: {} }),
});

export type PeerRunDependencies = {
  engine: () => Engine;
  harness: () => Harness;
  root: () => Conversation;
  context: Context;
  readSettings: () => Promise<SettingsValues>;
  /** The linked instance a call comes from. */
  caller: (headers: Headers) => LinkMember | undefined;
  /** This instance's checkout of a repository, by its origin remote. */
  projectFor: (repository: string) => Promise<string | undefined>;
  agentFor: (model: ModelChoice) => Promise<AgentSettings>;
  startChat: StartChat;
  readRun: (key: string) => Promise<RunRead | null>;
  /** Saves a run's branch from another instance to a file, for a run that moved here. */
  fetchBundle: FetchBundle;
  /** Where a run's branch is written while it travels between instances. */
  temp: string;
  owner?: OwnerPrincipal;
  clone: CloneRepository;
  folderRules: () => FolderRules;
  addProject: (path: string) => Promise<unknown>;
};

/** Starts the run once its checkout and branch are here, and stops one that was called off. */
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

// The pending starts as the root conversation keeps them.
const startsStore = (dependencies: PeerRunDependencies) => {
  const root = () => dependencies.root();

  return {
    read: async (key: string) =>
      (await dependencies.harness().snapshot(PeerStartsDoc, root().id, dependencies.context))
        ?.clones[key],
    note: (change: (clones: Record<string, PendingStart>) => void) =>
      root().commit(async (tx) => {
        change((await tx.doc(PeerStartsDoc, root().id)).clones);
      }, dependencies.context),
  };
};

type StartsStore = ReturnType<typeof startsStore>;

type Preparing = {
  dependencies: PeerRunDependencies;
  store: StartsStore;
  starter: Starter;
  cloneOnce: ReturnType<typeof createCloner>;
};

// The checkout the run works in, cloned when this instance hasn't got it yet.
const checkout = async ({ dependencies, cloneOnce }: Preparing, identity: string) =>
  (await dependencies.projectFor(identity)) ??
  cloneOnce({
    identity,
    cloneFolder: (await dependencies.readSettings()).cloneFolder ?? '',
    rules: dependencies.folderRules(),
    clone: dependencies.clone,
    addProject: dependencies.addProject,
  });

// Gets the run ready and starts it, unless it was called off meanwhile. Answers why it couldn't,
// or nothing once it started.
const prepareThenStart = async (preparing: Preparing, { key, caller, request }: StartInput) => {
  const { dependencies, store, starter } = preparing;
  let project: string | undefined;

  try {
    project = request.repository ? await checkout(preparing, request.repository) : undefined;
  } catch (error) {
    const { cloneFolder } = await dependencies.readSettings();

    return `Cloning failed: ${plainReason(error, [cloneFolder])}`;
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

// Why this instance can't clone the repository, or nothing when it can.
const cloneRefusal = async (dependencies: PeerRunDependencies, repository: string) => {
  if (!(await dependencies.readSettings()).cloneFolder)
    return `There's no checkout of ${repository} here, and no clone folder is set in Settings to clone it into. Add it as a project here, or set a clone folder, then start the run again.`;

  return repositoryAddress(repository) ? undefined : `${repository} isn't an address Visor clones.`;
};

// How a run waiting to start answers a look: why it failed, stopped, or still getting ready.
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

        await store.note((clones) => {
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

/**
 * Runs other instances start here that wait on something first: a repository this one hasn't got,
 * cloned into the owner's clone folder, or the branch a moved run carries on from. A background
 * task does it, since either outlasts the call that asked, then starts the run unless it was
 * stopped or released meanwhile.
 */
export const createPeerStarts = (dependencies: PeerRunDependencies, starter: Starter) => {
  const root = () => dependencies.root();
  const store = startsStore(dependencies);
  const { read, note } = store;
  const task = startTask({ dependencies, store, starter, cloneOnce: createCloner() });

  return {
    task,
    /** Starts the work a run waits on, or refuses in plain words when this instance can't. */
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
    /** The answer for a try that already failed or was called off, so it never starts after all. */
    replay: async (key: string, attempt: string | undefined) => {
      const earlier = await read(key);

      return earlier && earlier.attempt === attempt && (earlier.failed || earlier.cancelled)
        ? pendingReply(key, earlier)
        : undefined;
    },
    /** How a run waiting to start stands, or nothing when it isn't waiting. */
    lookFor: async (key: string): Promise<LinkedRunReply | undefined> => {
      const pending = await read(key);

      return pending && pendingReply(key, pending);
    },
    /**
     * Calls off a run still waiting to start, stopped or released: it never starts, and answers
     * as stopped from then on, even to a clone already under way. False when none was waiting.
     */
    cancel: async (key: string, attempt: string | undefined) => {
      let known = false;

      await note((clones) => {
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

/** Whether this instance has a checkout of a repository, or could clone one for a run. */
export const repositoryAnswer = async (dependencies: PeerRunDependencies, repository: string) => {
  const has = Boolean(await dependencies.projectFor(repository));
  const { cloneFolder } = await dependencies.readSettings();

  // The clone folder has to pass the rules a project folder does, or nothing clones there.
  const allowed =
    cloneFolder &&
    (await checkOwnerFolder(cloneFolder, dependencies.folderRules()).then(
      () => true,
      () => false,
    ));

  return { has, canClone: Boolean(allowed) && Boolean(repositoryAddress(repository)) };
};
