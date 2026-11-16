import { defineDoc, defineTask } from '@earendil-works/pi-durable';
import type { LinkedRunReply, LinkedRunRequest } from '@visor/shared/linked-runs';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import { checkOwnerFolder, type FolderRules } from '@/server/folders/owner-folders';
import { abortTask, ensureTask } from '@/server/runtime/harness';

import { cloneInto, type CloneRepository, repositoryAddress } from './clone';
import type { PeerRunDependencies } from './peer-runs';

/** The linked instance a request came from, as this one keeps it. */
export type Peer = { url: string; name: string };

type StartRequest = Extract<LinkedRunRequest, { action: 'start' }>;

/** A clone another instance's run waits on, by the run's key here, until it is in or failed. */
type PendingClone = { repository: string; task?: string; failed?: string };

/** The clones runs wait on, on the root conversation. */
const PeerClonesDoc = defineDoc<{ clones: Record<string, PendingClone> }>({
  kind: 'durable.peer-clones',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ clones: {} }),
});

export type CloneDependencies = PeerRunDependencies & {
  clone: CloneRepository;
  folderRules: () => FolderRules;
  addProject: (path: string) => Promise<unknown>;
};

type Starter = (caller: Peer, request: StartRequest) => Promise<LinkedRunReply>;

const cloningLook = (repository: string) => ({
  state: 'working' as const,
  note: `Cloning ${repository} here before the run starts.`,
  mark: `cloning:${repository}`,
});

type CloneInput = { key: string; caller: Peer; request: StartRequest };

// Clones the repository, unless an earlier pass before a restart already made it a project, then
// starts the run. Answers why either failed, or nothing once the run started.
const cloneThenStart = async (
  dependencies: CloneDependencies,
  start: Starter,
  { caller, request }: CloneInput,
) => {
  const identity = request.repository ?? '';

  try {
    if (!(await dependencies.projectFor(identity)))
      await cloneInto({
        identity,
        cloneFolder: (await dependencies.readSettings()).cloneFolder ?? '',
        rules: dependencies.folderRules(),
        clone: dependencies.clone,
        addProject: dependencies.addProject,
      });
  } catch (error) {
    return `Cloning failed: ${error instanceof Error ? error.message : 'it stopped.'}`;
  }

  const started = await start(caller, request).catch((error: unknown) => ({
    refused: `The run didn't start: ${error instanceof Error ? error.message : 'it stopped.'}`,
  }));

  return 'refused' in started ? started.refused : undefined;
};

/**
 * Runs other instances start here in a repository this one hasn't got: cloned into the owner's
 * clone folder by a background task, since a clone outlasts the call that asked, then started.
 */
export const createPeerClones = (dependencies: CloneDependencies, start: Starter) => {
  const note = (key: string, change: (clones: Record<string, PendingClone>) => void) =>
    dependencies.root().commit(async (tx) => {
      change((await tx.doc(PeerClonesDoc, dependencies.root().id)).clones);
    }, dependencies.context);

  const task = defineTask<CloneInput, { phase: 'clone' }, string>({
    name: 'durable.peer-clone',
    version: 1,
    initial: () => ({ phase: 'clone' }),
    phases: {
      clone: async ({ input }, runtime, context) => {
        const failed = await cloneThenStart(dependencies, start, input);

        await note(input.key, (clones) => {
          if (failed) clones[input.key] = { repository: input.request.repository ?? '', failed };
          else delete clones[input.key];
        });

        return runtime.commit(
          () =>
            ({ status: 'terminal', outcome: { status: 'completed', result: 'cloned' } }) as const,
          context,
        );
      },
    },
    abort: abortTask,
  });

  return {
    task,
    /** Starts the clone a run waits on, or refuses in plain words when this instance can't. */
    begin: async (key: string, caller: Peer, request: StartRequest): Promise<LinkedRunReply> => {
      const repository = request.repository ?? '';
      const { cloneFolder } = await dependencies.readSettings();

      if (!cloneFolder)
        return {
          refused: `There's no checkout of ${repository} here, and no clone folder is set in Settings to clone it into. Add it as a project here, or set a clone folder, then start the run again.`,
        };

      if (!repositoryAddress(repository))
        return { refused: `${repository} isn't an address Visor clones.` };

      await dependencies.root().commit(async (tx) => {
        const { clones } = await tx.doc(PeerClonesDoc, dependencies.root().id);
        const started = await ensureTask(tx, clones[key]?.task, task, { key, caller, request });
        const watching = started ?? clones[key]?.task;

        clones[key] = { repository, ...(watching ? { task: watching } : {}) };
      }, dependencies.context);

      return { key, look: cloningLook(repository) };
    },
    /** How a run waiting on its clone stands, or nothing when no clone is pending for it. */
    lookFor: async (key: string): Promise<LinkedRunReply | undefined> => {
      const pending = (
        await dependencies
          .harness()
          .snapshot(PeerClonesDoc, dependencies.root().id, dependencies.context)
      )?.clones[key];

      if (!pending) return undefined;

      return pending.failed
        ? { refused: pending.failed }
        : { key, look: cloningLook(pending.repository) };
    },
  };
};

export type PeerClones = ReturnType<typeof createPeerClones>;

/** Whether this instance has a checkout of a repository, or could clone one for a run. */
export const repositoryAnswer = async (dependencies: CloneDependencies, repository: string) => {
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
