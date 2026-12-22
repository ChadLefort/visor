import { expect, it } from 'bun:test';

import type { Message } from '@visor/shared/chats/transcript';
import { stageContext } from '@visor/shared/transcript/conversation-messages';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';

import { kickoffPrompt, stageInstructions, workflowContext } from './transitions';

const DEFAULT_STAGES = DEFAULT_WORKFLOW.stages.map(({ id, name }) => ({ id, name }));

it('presents workflow stage instructions as ticket context, never owner-authored text', () => {
  const raw = JSON.stringify({
    type: 'doc',
    version: 1,
    content: [{ type: 'text', text: 'Ticket description' }],
  });

  const message: Message = {
    id: 'stage',
    role: 'user',
    source: 'workflow',
    workflow: workflowContext('research', { key: 'PROJ-1', summary: 'Fixture', description: raw }),
    text: kickoffPrompt(
      {
        key: 'PROJ-1',
        source: 'jira',
        kind: 'coding',
        summary: 'Fixture',
        description: raw,
      },
      DEFAULT_WORKFLOW,
    ),
  };

  expect(stageContext(message)).toMatchObject({
    stage: 'Research',
    ticket: 'PROJ-1: Fixture',
    description: 'Ticket description',
    raw: message.text,
  });
  expect(
    stageContext({
      ...message,
      workflow: workflowContext('validate'),
      text: stageInstructions('validate', DEFAULT_WORKFLOW),
    }),
  ).toMatchObject({
    stage: 'Validate',
    ticket: 'Stage instructions',
  });
  expect(stageContext({ ...message, source: undefined })).toBeUndefined();
  expect(stageContext({ ...message, role: 'assistant' })).toBeUndefined();
});

it('keeps workflow context separate from ordinary text for local coding tasks', () => {
  const text = kickoffPrompt(
    {
      key: 'task-1',
      source: 'local',
      kind: 'coding',
      summary: 'Local work',
      description: 'First paragraph.\n\nSecond paragraph.',
    },
    DEFAULT_WORKFLOW,
  );

  expect(
    stageContext({
      id: 'local',
      role: 'user',
      source: 'workflow',
      workflow: workflowContext('research', {
        key: 'task-1',
        summary: 'Local work',
        description: 'First paragraph.\n\nSecond paragraph.',
      }),
      text,
    }),
  ).toEqual({
    stage: 'Research',
    ticket: 'task-1: Local work',
    description: 'First paragraph.\n\nSecond paragraph.',
    raw: text,
  });
  expect(stageContext({ id: 'owner', role: 'user', text })).toBeUndefined();
});

it('prefers structured context for general tasks over instruction-like prose', () => {
  const item = { key: 'task-2', summary: 'General work', description: 'A clear brief.' };
  const text = kickoffPrompt({ ...item, source: 'local', kind: 'general' }, DEFAULT_WORKFLOW);

  const message: Message = {
    id: 'general',
    role: 'user',
    source: 'workflow',
    workflow: workflowContext('research', item),
    text,
  };

  expect(stageContext(message)).toEqual({
    stage: 'Research',
    ticket: 'task-2: General work',
    description: 'A clear brief.',
    raw: text,
  });
  expect(stageContext({ ...message, text: 'Completely different instructions' })).toMatchObject({
    stage: 'Research',
    ticket: 'task-2: General work',
    description: 'A clear brief.',
  });
  expect(stageContext({ ...message, workflow: undefined }, DEFAULT_STAGES)).toBeUndefined();
});
