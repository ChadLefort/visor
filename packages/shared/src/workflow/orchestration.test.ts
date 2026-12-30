import { expect, test } from 'bun:test';

import {
  canCarryOn,
  canCombine,
  chatRunWorkflows,
  defaultStopsAfter,
  laterStages,
  lineIdFor,
  opensPullRequest,
  runWorkflows,
  stoppedAfter,
} from './orchestration';
import lineIdCases from './split-line-ids.fixtures.json';
import { DEFAULT_WORKFLOW, enabledStages, RESEARCH_ONLY_WORKFLOW } from './workflow-config';
import type { NamedWorkflow } from './workflow-config';

const stage = (id: string, rules: Partial<NamedWorkflow['stages'][number]> = {}) => ({
  id,
  name: id.charAt(0).toUpperCase() + id.slice(1),
  instructions: `Do ${id}.`,
  commands: [],
  enabled: true,
  readOnly: false,
  skippable: false,
  requiresPullRequest: false,
  movesJira: false,
  returnsTo: [],
  ...rules,
});

const owned: NamedWorkflow = {
  id: 'ship-it',
  name: 'Ship it',
  stages: [
    stage('plan', { readOnly: true }),
    stage('build'),
    stage('ship', { requiresPullRequest: true }),
  ],
};

const quiet: NamedWorkflow = {
  id: 'quiet',
  name: 'Quiet',
  stages: [stage('look', { readOnly: true }), stage('change'), stage('tidy')],
};

const workflowOf = (orchestrator: boolean) =>
  chatRunWorkflows({
    workflow: DEFAULT_WORKFLOW,
    workflows: [RESEARCH_ONLY_WORKFLOW, owned, quiet],
    orchestrator,
  });

test("a chat's run stops by default where the workflow's runs hand back, short of a pull request", () => {
  for (const orchestrator of [true, false]) {
    const of = workflowOf(orchestrator);

    expect(defaultStopsAfter(of())).toBe('validate');
    expect(defaultStopsAfter(of('research-only'))).toBe('research');
    expect(defaultStopsAfter(of('ship-it'))).toBe('build');
    expect(defaultStopsAfter(of('quiet'))).toBe('tidy');
  }
});

test("a chat's run can stop after its workflow's own stages, never the split lane's", () => {
  const workflow = workflowOf(true)();

  expect(enabledStages(workflow).map((each) => each.id)).toEqual(
    DEFAULT_WORKFLOW.stages.map((each) => each.id),
  );
  expect(laterStages(workflow, 'review').map((each) => each.id)).toEqual(['publish', 'babysit']);
});

test('a run opens a pull request once it stops at or past the first stage that needs one', () => {
  const workflow = workflowOf(false)();

  expect(opensPullRequest(workflow, 'review')).toBe(false);
  expect(opensPullRequest(workflow, 'publish')).toBe(true);
  expect(opensPullRequest(workflow, 'babysit')).toBe(true);
  expect(opensPullRequest(workflowOf(false)('quiet'), 'tidy')).toBe(false);
});

test("only a chat's run that handed back here carries on, and combines once it has a branch", () => {
  const run = { state: 'handed-back' as const, stopsAfter: 'validate', branch: 'api' };

  expect(canCarryOn(run)).toBe(true);
  expect(canCombine(run)).toBe(true);
  expect(canCombine({ ...run, branch: undefined })).toBe(false);
  expect(canCarryOn({ ...run, state: 'working' })).toBe(false);
  expect(canCarryOn({ ...run, stopsAfter: undefined })).toBe(false);
  expect(canCombine({ ...run, instance: { url: 'https://studio.example.com' } })).toBe(false);
});

test('a run stopped where it handed back, and before that where its line says it stops', () => {
  expect(stoppedAfter({ stopsAfter: 'babysit', stoppedAt: 'validate' })).toBe('validate');
  expect(stoppedAfter({ stopsAfter: 'babysit' })).toBe('babysit');
});

test('each workflow a run can follow names the stages it can stop after', () => {
  const { workflows } = runWorkflows({ workflow: DEFAULT_WORKFLOW, workflows: [owned, quiet] });

  expect(workflows.map(({ id, stops }) => [id, stops.map((each) => each.id)])).toEqual([
    ['default', DEFAULT_WORKFLOW.stages.map((each) => each.id)],
    ['ship-it', ['plan', 'build', 'ship']],
    ['quiet', ['look', 'change', 'tidy']],
  ]);
  expect(workflows[1]?.stops[0]).toEqual({ id: 'plan', name: 'Plan' });
});

test('each workflow says where its runs stop by default and which stops open a pull request', () => {
  const { workflows } = runWorkflows({ workflow: DEFAULT_WORKFLOW, workflows: [owned, quiet] });

  expect(
    workflows.map(({ id, defaultStop, pullRequestStops }) => [id, defaultStop, pullRequestStops]),
  ).toEqual([
    ['default', 'validate', ['publish', 'babysit']],
    ['ship-it', 'build', ['ship']],
    ['quiet', 'tidy', []],
  ]);
});

test.each(lineIdCases)('a part titled $title takes the id $id', ({ title, taken, id }) => {
  expect(lineIdFor(title, new Set(taken))).toBe(id);
});
