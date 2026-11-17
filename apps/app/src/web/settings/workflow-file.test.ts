import { expect, it } from 'bun:test';

import {
  DEFAULT_WORKFLOW,
  RESEARCH_ONLY_WORKFLOW,
  WorkflowConfigSchema,
} from '@visor/shared/workflow-config';

import { parseWorkflowDraft } from './workflow-draft';
import { draft } from './workflow-draft.fixture';
import { readWorkflowFile, workflowFile } from './workflow-file';

it('names a field a workflow file leaves out or gets wrong, in plain words', () => {
  const [research, ...rest] = DEFAULT_WORKFLOW.stages;
  const { instructions: _left, ...noInstructions } = research ?? {};

  expect(
    readWorkflowFile(JSON.stringify({ ...DEFAULT_WORKFLOW, stages: [noInstructions, ...rest] })),
  ).toEqual({ error: "That file isn't a Visor workflow. It has no Research instructions." });
  expect(
    readWorkflowFile(JSON.stringify({ ...DEFAULT_WORKFLOW, pullRequests: { draft: 'yes' } })),
  ).toEqual({
    error:
      "That file isn't a Visor workflow. Open pull requests as drafts should be true or false.",
  });
  expect(
    readWorkflowFile(
      JSON.stringify({
        ...DEFAULT_WORKFLOW,
        stages: DEFAULT_WORKFLOW.stages.map((stage) =>
          stage.id === 'review' ? { ...stage, name: 'Validate' } : stage,
        ),
      }),
    ),
  ).toEqual({
    error: "That file isn't a Visor workflow. Validate name: Another stage has this name.",
  });
});

it('reads only the workflow format with a list of stages', () => {
  const fixed = {
    instructions: { research: 'Read it.' },
    skippedStages: [],
    validateCommands: [],
    jira: { moveStages: [], moveTo: [] },
    pullRequests: { draft: false },
  };

  const read = readWorkflowFile(JSON.stringify(fixed));

  expect('error' in read && read.error).toStartWith("That file isn't a Visor workflow.");
});

it('exports the form as a file Import reads back', () => {
  const edited = { ...draft(), moveTo: ['In Review'], draft: true };
  const [first, ...rest] = edited.stages;

  if (!first) throw new Error('No first stage.');

  edited.stages = [{ ...first, commands: 'bun run check\n\n  bun test ' }, ...rest];

  const read = readWorkflowFile(workflowFile(edited));

  expect(read).toEqual({
    workflow: WorkflowConfigSchema.parse(parseWorkflowDraft(edited).data?.workflow),
  });
  expect('workflow' in read && read.workflow.stages[0]?.commands).toEqual([
    'bun run check',
    'bun test',
  ]);
  expect(readWorkflowFile(workflowFile(draft()))).toEqual({ workflow: DEFAULT_WORKFLOW });
});

it('exports a workflow beside the default as a whole workflow, under the default’s rules', () => {
  const edited = { ...draft(), moveTo: ['In Review'], draft: true };
  const read = readWorkflowFile(workflowFile(edited, 0));

  expect(read).toEqual({
    workflow: {
      stages: RESEARCH_ONLY_WORKFLOW.stages,
      jira: { moveTo: ['In Review'] },
      pullRequests: { draft: true },
    },
  });
});
