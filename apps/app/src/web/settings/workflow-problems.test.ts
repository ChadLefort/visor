import { expect, it } from 'bun:test';

import { draft, withHotfix } from './workflow-draft.fixture';
import { workflowFieldError, workflowProblem } from './workflow-problems';

it('says which list repeats a status, and what to do', () => {
  const repeated = { ...draft(), moveTo: ['In Review', 'In Review'] };

  expect(workflowProblem(repeated, draft())).toBe(
    'Statuses tickets can move to: List each status once.',
  );
});

it('marks the stage field a problem is about, by the name the form gives it', () => {
  const stages = draft().stages.map((stage) =>
    stage.id === 'review' ? { ...stage, name: 'validate' } : stage,
  );

  expect(workflowFieldError({ ...draft(), stages }, 'stages[5].name')).toBe(
    'Another stage has this name.',
  );
  expect(workflowFieldError({ ...draft(), stages }, 'stages[4].name')).toBeUndefined();

  const off = draft().stages.map((stage) => ({ ...stage, enabled: false }));

  expect(workflowFieldError({ ...draft(), stages: off }, 'stages')).toBe(
    'Turn on at least one stage.',
  );
});

it('names the workflow a problem is in, and marks its field', () => {
  const hotfix = withHotfix();

  const broken = {
    ...hotfix,
    workflows: hotfix.workflows.map((workflow) =>
      workflow.id === 'hotfix'
        ? {
            ...workflow,
            stages: workflow.stages.map((stage, index) =>
              index === 0 ? { ...stage, skippable: true } : stage,
            ),
          }
        : workflow,
    ),
  };

  expect(workflowFieldError(broken, 'workflows[1].stages[0].skippable')).toStartWith(
    'The first stage that runs plans the work',
  );
  expect(workflowFieldError(broken, 'stages[0].skippable')).toBeUndefined();
  expect(workflowProblem(broken, draft())).toStartWith(
    'Research "The first stage can leave it out" in Hotfix: The first stage',
  );

  const taken = {
    ...hotfix,
    workflows: hotfix.workflows.map((workflow) => ({ ...workflow, name: 'Hotfix' })),
  };

  expect(workflowFieldError(taken, 'workflows[1].name')).toBe('Another workflow has this name.');
  expect(workflowProblem(taken, draft())).toBe('Hotfix name: Another workflow has this name.');
});
