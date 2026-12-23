import type { Context } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import { RequestError } from '@visor/shared/responses';

import { stableKey } from '~/server/chats/chat-key';
import { captureGit } from '~/server/processes/git';
import type { StoredItem } from '~/server/workflow/documents';

import type { StoredRun } from './documents';
import { fetchLanded } from './run-bundle';
import type { FetchBundle } from './run-bundle';
import type { RunLook } from './run-report';
import { readOrchestrator } from './split';
import type { RunWatchInput } from './split';

export type LandingDependencies = {
  temp: string;
  harness: () => Harness;
  conversationFor: (key: string) => Promise<Conversation>;
  context: Context;
  identity: (path: string) => Promise<string | undefined>;
  fetchBundle: FetchBundle;
};

export const slug = (branch: string) =>
  branch
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '');

const NAME_LIMIT = 100;

const fitted = (name: string) => {
  if (name.length <= NAME_LIMIT) return name;

  const unique = stableKey('landed', [name]).slice(-8);

  return `${name.slice(0, NAME_LIMIT - unique.length - 1).replace(/[-.]+$/, '')}-${unique}`;
};

const landedName = (stem: string, branch: string, from = '') => {
  const name = slug(branch);
  const own = `${slug(stem)}-`;
  const part = (name.startsWith(own) ? name.slice(own.length) : name).slice(0, 60) || 'run';

  return fitted([stem, part, slug(from) || 'linked'].join('-'));
};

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

  const local = await freeName(
    repository,
    landedName(run.stem ?? item.key, branch, run.instance?.name),
  );

  const landing = await fetchLanded(
    dependencies.fetchBundle,
    input.instance ?? '',
    {
      origin: item.key,
      run: run.key,
      repository: identity ?? '',
      ...(run.chat ? { chat: true as const } : {}),
    },
    { repository, ref: `refs/heads/${branch}`, local, temp: dependencies.temp },
  );

  if ('unsent' in landing) return { refused: 'It sent nothing for the whole branch.' };

  return 'thin' in landing ? { refused: "The run's branch couldn't be fetched whole." } : landing;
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

export const landRemote = async (
  dependencies: LandingDependencies,
  input: RunWatchInput,
  look: RunLook,
): Promise<RunLook> => {
  if (look.state !== 'handed-back' || !look.branch || !look.head) return look;

  const { item, split } = await readOrchestrator(
    dependencies,
    await dependencies.conversationFor(input.orchestrator),
  );

  const run = split?.runs.find((each) => each.key === input.run);
  const repository = run?.project ?? item?.sourceRepo;

  if (!item || !run || !repository) return look;

  if (run.landed === look.head) {
    return { ...look, branch: run.branch ?? look.branch, landed: look.head };
  }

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
    if (error instanceof RequestError && error.code === 'invalid-request') {
      return refusedLook(look, error.message);
    }

    return unlanded(
      look,
      `Its branch hasn't come here yet${error instanceof Error ? `: ${error.message.replace(/\.$/, '')}` : ''}. Visor keeps trying.`,
    );
  }
};
