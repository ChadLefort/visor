import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { LINK_REPOSITORY_PATH, LINK_RUN_BUNDLE_PATH, LINK_RUN_PATH } from '@visor/shared/link/link';

import type { LinkedRunLook, LinkedRunReply } from '~/server/orchestration/linked-runs';
import {
  parseLinkedRepository,
  parseLinkedRun,
  parseLinkedRunBundle,
  withPage,
} from '~/server/orchestration/peer-runs';
import { bundleReply } from '~/server/orchestration/run-bundle';
import { standingOf } from '~/server/orchestration/run-news';

import type { LinkedWork } from '../linked';
import { git } from '../workspace';
import { MACHINE_PARTS } from './parts';
import type { MachinePart } from './parts';

type PartRun = {
  key: string;
  instance: string;
  checkout: string;
  branch: string;
  look: LinkedRunLook;
};

const commitPart = async (checkout: string, branch: string, part: MachinePart) => {
  await git(checkout, 'switch', '--quiet', '--create', branch, 'origin/main', '--no-track');

  for (const [file, content] of Object.entries(part.files)) {
    await mkdir(dirname(join(checkout, file)), { recursive: true });
    await writeFile(join(checkout, file), content);
  }

  await git(checkout, 'add', '.');
  await git(checkout, 'commit', '--quiet', '--message', part.commit);

  return git(checkout, 'rev-parse', 'HEAD');
};

const cloneCheckouts = async (repository: string, root: string) => {
  await git(repository, 'remote', 'set-url', 'origin', `file://${repository}.git`);

  const checkouts = new Map<string, string>();

  for (const { instance } of MACHINE_PARTS) {
    const checkout = join(root, 'machines', new URL(instance).hostname, 'test-chambers');

    await mkdir(dirname(checkout), { recursive: true });
    await git(root, 'clone', '--quiet', `file://${repository}.git`, checkout);
    await git(checkout, 'config', 'user.name', 'Chell Johnson');
    await git(checkout, 'config', 'user.email', 'chell.johnson@aperture.example');
    checkouts.set(instance, checkout);
  }

  return checkouts;
};

const workOn = async (
  { checkout, branch }: PartRun,
  part: MachinePart,
  ms: number,
): Promise<LinkedRunLook> => {
  try {
    const [head] = await Promise.all([commitPart(checkout, branch, part), Bun.sleep(ms)]);

    return {
      state: 'handed-back',
      stage: 'Validate',
      provider: 'anthropic',
      branch,
      head,
      answer: part.answer,
      mark: `handed-back:${head}`,
    };
  } catch (error) {
    return { state: 'failed', note: String(error).slice(0, 2000), mark: 'failed' };
  }
};

const createPartRuns = (changed: (instance: string) => void, pace: number) => {
  const runs = new Map<string, PartRun>();

  const start = (
    id: string,
    { instance, checkout }: Pick<PartRun, 'instance' | 'checkout'>,
    { part, stem }: { part: MachinePart; stem: string },
  ) => {
    const run: PartRun = {
      key: `task-${crypto.randomUUID()}`,
      instance,
      checkout,
      branch: `${stem}-${part.branch}`,
      look: { state: 'working', stage: 'Implement', provider: 'anthropic', mark: 'working' },
    };

    runs.set(id, run);
    changed(instance);

    void workOn(run, part, part.workMs * pace).then((look) => {
      run.look = look;
      changed(instance);
    });

    return run;
  };

  return {
    start,
    find: (id: string) => runs.get(id),
    standings: (instance: string) =>
      Object.fromEntries(
        [...runs.values()]
          .filter((run) => run.instance === instance)
          .map(({ key, look }) => [
            key,
            standingOf({ status: look.state === 'working' ? 'running' : 'completed' }),
          ]),
      ),
  };
};

const runFor = (
  runs: ReturnType<typeof createPartRuns>,
  machine: Pick<PartRun, 'instance' | 'checkout'>,
  body: unknown,
): LinkedRunReply => {
  const request = parseLinkedRun(body);
  const id = `${machine.instance} ${request.origin} ${request.run}`;
  const run = runs.find(id);

  if (request.action === 'start') {
    const part = MACHINE_PARTS.find(({ brief }) => brief === request.brief);

    if (!part) return { refused: 'This machine only takes the parts of the demo.' };

    const { key } = run ?? runs.start(id, machine, { part, stem: request.stem ?? request.origin });

    return withPage({ key }, request);
  }

  if (!run) return { refused: 'That run is gone from this instance.' };

  if (request.action === 'look') return { key: run.key, look: run.look };

  if (request.action === 'message') return { refused: 'This machine is done with its part.' };

  return { key: run.key };
};

export const createPartMachines = async (
  repository: string,
  root: string,
  changed: (instance: string) => void,
  pace = 1,
): Promise<LinkedWork> => {
  const checkouts = await cloneCheckouts(repository, root);
  const runs = createPartRuns(changed, pace);

  const bundleFor = (instance: string, body: unknown) => {
    const request = parseLinkedRunBundle(body);
    const run = runs.find(`${instance} ${request.origin} ${request.run}`);

    return run
      ? bundleReply(run.checkout, `refs/heads/${run.branch}`, Boolean(request.full), root)
      : new Response(null, { status: 204 });
  };

  const answer: LinkedWork['answer'] = async (instance, pathname, request) => {
    const checkout = checkouts.get(instance);

    if (!checkout) return undefined;

    if (pathname === LINK_REPOSITORY_PATH) {
      parseLinkedRepository(await request.json());

      return Response.json({ has: true, canClone: false });
    }

    if (pathname === LINK_RUN_PATH) {
      return Response.json(runFor(runs, { instance, checkout }, await request.json()));
    }

    return pathname === LINK_RUN_BUNDLE_PATH
      ? bundleFor(instance, await request.json())
      : undefined;
  };

  return { answer, standings: runs.standings };
};
