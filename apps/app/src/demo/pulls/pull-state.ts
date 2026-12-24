import * as z from 'zod';

import { PASSED_PULL } from '../needs/needs-pulls';
import { RUNS } from '../runs/runs';
import {
  AUTHORED,
  CHAMBER_PULL,
  ENDED,
  labelled,
  LARGE_PULLS,
  OPENED_BY_AGENTS,
  pull,
  REVIEWING,
} from './pulls';
import type { Pull } from './pulls';

export type OpenedPulls = Map<number, string>;

type Reply = { author: { login: string }; body: string; createdAt: string };

type Options = { rows: number; needsStory: boolean; openedPulls: OpenedPulls };

const CHAMBER_DESCRIPTION = [
  '## Summary',
  '',
  'The chamber board fits a phone now, without scrolling sideways.',
  '',
  '- The cards lose their fixed 340px, and the grid picks as many columns as fit',
  '- A chamber in test takes a whole row',
  '- A chamber without its cake still turns red',
].join('\n');

export const createPullState = ({ rows, needsStory, openedPulls }: Options) => {
  const { authored, reviewing, ended, openedByAgents, large, runs } = structuredClone({
    authored: AUTHORED,
    reviewing: REVIEWING,
    ended: ENDED,
    openedByAgents: OPENED_BY_AGENTS,
    large: LARGE_PULLS,
    runs: RUNS,
  });

  if (needsStory) openedPulls.set(PASSED_PULL, new Date().toISOString());

  return {
    stack: authored,
    mine: [
      ...authored,
      ...Array.from({ length: rows }, (_, index) =>
        pull(1000 + index, `Tidy the notes for test chamber ${index + 1}`),
      ),
      ...(rows ? large : []),
    ],
    requested: needsStory ? [] : reviewing,
    listed: [...authored, ...reviewing, ...ended],
    openedByAgents,
    large,
    runs,
    openedPulls,
    resolvedThreads: new Set<string>(),
    checkedAgain: new Set<number>(),
    threadReplies: new Map<string, Reply[]>(),
    viewedFiles: new Set<string>(),
    descriptions: new Map([[CHAMBER_PULL.number, CHAMBER_DESCRIPTION]]),
  };
};

export type PullState = ReturnType<typeof createPullState>;

export const sinceOpened = ({ openedPulls }: PullState, node: Pull) => {
  const opened = openedPulls.get(node.number);

  return opened && opened > node.updatedAt ? { ...node, updatedAt: opened } : node;
};

export const findPull = ({ listed, openedByAgents, large }: PullState, number: number) =>
  [...listed, ...openedByAgents, ...large].find((item) => item.number === number);

const LabelsBodySchema = z.object({ labels: z.array(z.unknown()) });

const DescriptionBodySchema = z.object({ body: z.string() });

export const editLabels = (state: PullState, method: string, path = '', body?: string) => {
  const added = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)\/labels$/.exec(path);
  const removed = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)\/labels\/(.+)$/.exec(path);
  const node = findPull(state, Number(added?.[1] ?? removed?.[1]));

  if (!node) return false;

  const names = new Set(node.labels.nodes.map((label) => label.name));
  const input: unknown = method === 'POST' && body ? JSON.parse(body) : undefined;

  for (const name of LabelsBodySchema.safeParse(input).data?.labels ?? []) names.add(String(name));

  if (method === 'DELETE' && removed?.[2]) names.delete(decodeURIComponent(removed[2]));

  node.labels = labelled([...names]);

  return true;
};

export const editDescription = ({ descriptions }: PullState, path = '', body?: string) => {
  const edited = /^repos\/[^/]+\/[^/]+\/pulls\/(\d+)$/.exec(path);
  const input: unknown = edited?.[1] && body ? JSON.parse(body) : undefined;

  const description = DescriptionBodySchema.safeParse(input).data?.body;

  if (edited?.[1] && description !== undefined) descriptions.set(Number(edited[1]), description);
};

const MERGING = /^repos\/[^/]+\/[^/]+\/pulls\/(\d+)\/merge-async$/;

export const mergePull = (state: PullState, path = '') => {
  const node = findPull(state, Number(MERGING.exec(path)?.[1]));

  if (!node) return undefined;

  const now = new Date().toISOString();

  Object.assign(node, {
    state: 'MERGED',
    mergeable: 'UNKNOWN',
    updatedAt: now,
    mergedAt: now,
    mergedBy: { login: 'cjohnson' },
    mergeCommit: { oid: '9d1e6b4f27a35c80e2f4d6a8b0c1e3f5a7b9d2c4' },
    closedAt: now,
  });

  return JSON.stringify({ status: 'merged', details: {} });
};

const RERUNNING = /^repos\/[^/]+\/[^/]+\/actions\/runs\/(\d+)\/rerun/;

export const rerunChecks = ({ runs, listed, checkedAgain }: PullState, path = '') => {
  const run = runs.find(({ databaseId }) => databaseId === Number(RERUNNING.exec(path)?.[1]));
  const node = listed.find(({ headRefName }) => headRefName === run?.headBranch);

  if (!run || !node) return;

  checkedAgain.add(node.number);
  node.commits = { nodes: [{ commit: { statusCheckRollup: { state: 'PENDING' } } }] };
  Object.assign(run, { status: 'in_progress', conclusion: '' });
};
