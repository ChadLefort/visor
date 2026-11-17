import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import type { LinkedRunBundleRequest } from '@visor/shared/linked-runs';
import { WorkflowControlError } from '@visor/shared/responses';

import { captureGit } from '@/server/processes/git';
import { ItemDoc, type StoredItem } from '@/server/workflow/documents';

import { SplitDoc, type StoredRun } from './documents';
import { landBundle } from './run-bundle';
import type { RunLook } from './run-report';
import type { RunWatchInput } from './split';

export type LandingDependencies = {
  /** Where a fetched branch waits, as a bundle, until it lands. */
  temp: string;
  harness: () => Harness;
  conversationFor: (key: string) => Promise<Conversation>;
  context: Context;
  identity: (path: string) => Promise<string | undefined>;
  /** Saves the run's branch to `dest` as a bundle; false when it had no commits to send. */
  fetchBundle: (url: string, request: LinkedRunBundleRequest, dest: string) => Promise<boolean>;
};

const slug = (branch: string) =>
  branch
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'run';

// A new branch under the orchestrator's key for the run's work: a later hand-back lands beside it.
const freeName = async (repository: string, base: string) => {
  for (let count = 1; count < 50; count++) {
    const name = count === 1 ? base : `${base}-${count}`;

    const taken = await captureGit(
      ['-C', repository, 'rev-parse', '--verify', '--quiet', `refs/heads/${name}`],
      { stderr: 'ignore' },
    );

    if (taken.code !== 0) return name;
  }

  return `${base}-${Date.now()}`;
};

const stored = async (dependencies: LandingDependencies, input: RunWatchInput) => {
  const conversation = await dependencies.conversationFor(input.orchestrator);
  const harness = dependencies.harness();
  const item = (await harness.snapshot(ItemDoc, conversation.id, dependencies.context))?.item;
  const split = await harness.snapshot(SplitDoc, conversation.id, dependencies.context);

  return { item, run: split?.runs.find((each) => each.key === input.run) };
};

// Fetches the bundle, and the full one when this repository lacks the base it was cut against.
export const fetchAndLand = async (
  dependencies: LandingDependencies,
  context: {
    input: RunWatchInput;
    item: StoredItem;
    run: StoredRun;
    repository: string;
    branch: string;
  },
) => {
  const { input, item, run, repository, branch } = context;
  const identity = await dependencies.identity(repository);
  const folder = await mkdtemp(join(dependencies.temp, 'visor-run-landing-'));
  const file = join(folder, 'run.bundle');
  const local = await freeName(repository, `${run.stem ?? item.key}-${slug(branch)}`);

  const request: LinkedRunBundleRequest = {
    origin: item.key,
    run: run.key,
    repository: identity ?? '',
    ...(run.chat ? { chat: true as const } : {}),
  };

  try {
    for (const full of [false, true]) {
      const sent = await dependencies.fetchBundle(
        input.instance ?? '',
        { ...request, ...(full ? { full } : {}) },
        file,
      );

      // Nothing past the base is no commits; nothing at all for the whole branch is wrong.
      if (!sent)
        return full
          ? { refused: 'It sent nothing for the whole branch.' }
          : { empty: true as const };

      const landing = await landBundle({ repository, file, branch, local });

      if (!('thin' in landing)) return landing;
    }

    return { refused: "The run's branch couldn't be fetched whole." };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};

const unlanded = (look: RunLook, note: string): RunLook => ({
  ...look,
  state: 'working',
  note,
  mark: `${look.mark}:unlanded`,
});

// A branch that can never come, like one too large or from another repository, fails the hand-back
// with the reason, rather than be fetched again on every look.
const refusedLook = (look: RunLook, reason: string): RunLook => ({
  ...look,
  state: 'failed',
  note: `Its branch can't come here: ${reason}`,
  mark: `${look.mark}:refused`,
});

/**
 * A run on another instance counts as handed back only once its branch is in this repository:
 * landed as a new branch under the orchestrator's key, once for each commit at its tip. Until
 * then it stays working with a plain note while the branch may yet come, and fails once it never
 * can.
 */
export const landRemote = async (
  dependencies: LandingDependencies,
  input: RunWatchInput,
  look: RunLook,
): Promise<RunLook> => {
  if (look.state !== 'handed-back' || !look.branch || !look.head) return look;

  const { item, run } = await stored(dependencies, input);
  const repository = run?.project ?? item?.sourceRepo;

  if (!item || !run || !repository) return look;

  if (run.landed === look.head)
    return { ...look, branch: run.branch ?? look.branch, landed: look.head };

  // A run moving brings its branch here once, as the move goes on; landing it on every look meanwhile
  // would land it again under a new name each time.
  if (run.move && !run.move.done) return look;

  try {
    const landing = await fetchAndLand(dependencies, {
      input,
      item,
      run,
      repository,
      branch: look.branch,
    });

    if ('empty' in landing) return { ...look, branch: undefined };

    return 'landed' in landing
      ? { ...look, branch: landing.landed, landed: look.head }
      : refusedLook(look, landing.refused);
  } catch (error) {
    // The other instance refused it, as one too large to take, rather than being slow or away.
    if (error instanceof WorkflowControlError && error.code === 'invalid-request')
      return refusedLook(look, error.message);

    return unlanded(
      look,
      `Its branch hasn't come here yet${error instanceof Error ? `: ${error.message.replace(/\.$/, '')}` : ''}. Visor keeps trying.`,
    );
  }
};
