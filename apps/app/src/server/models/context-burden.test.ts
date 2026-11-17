import { expect, it } from 'bun:test';

import type { Message } from '@earendil-works/pi-ai';
import type { ContextView } from '@earendil-works/pi-durable';
import { obj, str } from '@earendil-works/pi-schema';

import { estimateActiveContext } from './agent';
import { contextBurden } from './context-burden';

const at = 1;

const messages: Message[] = [
  {
    role: 'system',
    content: 'You are Pi. '.repeat(40),
    sections: {
      persona: '<persona>Friendly.</persona>',
      memory: '<memory>Likes tea.</memory>',
      global_instructions: '<global_instructions>Be brief, always.</global_instructions>',
      'connected-tabs': '<connected-tabs>Tabs.</connected-tabs>',
    },
    toolsAdded: [
      {
        name: 'read',
        description: 'Read a file.',
        parameters: obj({ path: str() }),
      },
      { name: 'bash', description: 'Run a command. '.repeat(20), parameters: obj({}) },
    ],
    timestamp: at,
  },
  { role: 'user', content: 'Fix the build. '.repeat(10), timestamp: at },
  {
    role: 'system',
    content: '',
    sections: { memory: null },
    toolsAdded: [{ name: 'screen_open', description: 'Open a page.', parameters: obj({}) }],
    timestamp: at,
  },
  {
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: 'Look at the logs first. '.repeat(8) },
      { type: 'text', text: 'Checking.' },
      { type: 'toolCall', id: 'c1', name: 'bash', arguments: { command: 'bun run build' } },
    ],
    timestamp: at,
  } as Message,
  {
    role: 'toolResult',
    toolCallId: 'c1',
    toolName: 'bash',
    content: [{ type: 'text', text: 'error TS2322\n'.repeat(30) }],
    isError: false,
    timestamp: at,
  } as Message,
];

const view = {
  head: undefined,
  entries: [],
  contributions: [],
  messages,
} as unknown as ContextView;

it('splits the context into instructions, tools and the conversation, largest first', () => {
  const burden = contextBurden(view);
  const [instructions, tools, conversation] = burden.parts;

  expect(burden.parts.map((part) => part.label)).toEqual(['Instructions', 'Tools', 'Conversation']);

  // A section a later message took away is gone, and a tool loaded later is there.
  // Sections read as the owner knows them, or as their own name in plain words.
  expect(instructions?.items.map((item) => item.label)).toEqual([
    'Base prompt',
    'Global AGENTS.md',
    'Connected tabs',
    'Persona',
  ]);
  expect(tools?.items.map((item) => item.label)).toEqual(['bash', 'read', 'screen_open']);
  expect(conversation?.items.map((item) => item.label)).toEqual([
    'Tool results',
    'Thinking',
    'Your messages',
    'Tool calls',
    'Replies',
  ]);
  expect(burden.tokens).toBe(burden.parts.reduce((sum, part) => sum + part.tokens, 0));
});

it('comes to about what the status line shows', () => {
  const shown = estimateActiveContext(view) ?? 0;

  // Each part rounds up on its own, so it can only be a few tokens over.
  expect(contextBurden(view).tokens).toBeGreaterThanOrEqual(shown - 2);
  expect(contextBurden(view).tokens).toBeLessThanOrEqual(shown + 15);
});
