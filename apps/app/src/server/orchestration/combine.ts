import { createHash } from 'node:crypto';

import { WorkflowControlError } from '@visor/shared/responses';
import { canCombine, SPLIT_TITLE_LIMIT } from '@visor/shared/workflow/orchestration';
import type { CombineRuns, SplitLine } from '@visor/shared/workflow/orchestration';
import { DEFAULT_WORKFLOW, withSplitLane } from '@visor/shared/workflow/workflow-config';

import { SplitDoc } from './documents';
import type { StoredRun } from './documents';
import { findRun } from './runs';
import { recordLine, startRecorded } from './split';
import type { SplitDependencies } from './split';
import { combineGuidance } from './stages';

// The same picks in the same order make the same line, so a retried Combine records and starts
// its run once.
const combineId = (runs: readonly StoredRun[]) =>
  `combine-${createHash('sha256')
    .update(runs.map((run) => run.key).join('\n'))
    .digest('hex')
    .slice(0, 12)}`;

const invalid = (message: string) => new WorkflowControlError('invalid-request', message);

const COMBINE_INSTRUCTIONS =
  withSplitLane(DEFAULT_WORKFLOW.stages).find(
    (stage) => stage.lane && !stage.kind && !stage.readOnly,
  )?.instructions ?? '';

const titleOf = (runs: readonly StoredRun[]) => {
  const title = `Combine: ${runs.map((run) => run.title).join(', ')}`;

  return title.length > SPLIT_TITLE_LIMIT
    ? `${title.slice(0, SPLIT_TITLE_LIMIT - 1).trimEnd()}…`
    : title;
};

const briefOf = (runs: readonly StoredRun[], stem: string) =>
  [
    'Bring the work of these runs together as one stack, in this order:',
    runs
      .map((run, index) => `${index + 1}. "${run.title}" on the branch \`${run.branch}\``)
      .join('\n'),
    COMBINE_INSTRUCTIONS,
    combineGuidance(stem),
    'Then go on through your workflow to the stage your part stops after.',
  ].join('\n\n');

const pickedRuns = (runs: readonly StoredRun[], names: readonly string[]) => {
  const picked = [...new Set(names)].map((name) => {
    const run = findRun(runs, name);

    if (!run) throw invalid(`This chat has no run called ${name}.`);

    if (!canCombine(run)) {
      throw invalid(`"${run.title}" hasn't handed back a branch here to combine.`);
    }

    return run;
  });

  if (picked.length < 2) throw invalid('Pick two runs or more to combine.');

  if (new Set(picked.map((run) => run.project)).size > 1) {
    throw invalid('Only runs in the same project combine into one stack.');
  }

  return picked;
};

export const combineRuns = async (
  dependencies: SplitDependencies,
  key: string,
  input: CombineRuns,
) => {
  const conversation = await dependencies.engine().conversationFor(key);

  const split = await dependencies
    .harness()
    .snapshot(SplitDoc, conversation.id, dependencies.context);

  if (split?.mode !== 'chat') {
    throw invalid("Only a chat's runs combine this way; staged work combines in its own stage.");
  }

  const picked = pickedRuns(split.runs, input.runs);
  const id = combineId(picked);
  const project = picked[0]?.project;

  const line: SplitLine = {
    id,
    title: titleOf(picked),
    brief: briefOf(picked, split.stem ?? key),
    ...(project ? { project } : {}),
    ...(input.stopsAfter ? { stopsAfter: input.stopsAfter } : {}),
  };

  await recordLine(dependencies, key, line);

  return startRecorded(dependencies, key);
};
