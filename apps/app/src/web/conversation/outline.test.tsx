import { expect, it } from 'bun:test';

import { MessageSchema } from '@visor/shared/chats/transcript';
import type { Message } from '@visor/shared/chats/transcript';
import { conversationMessages } from '@visor/shared/transcript/conversation-messages';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';
import { renderToStaticMarkup } from 'react-dom/server';

import { ConversationOutline } from './ConversationOutline';
import { atLatest, conversationOutline, outlineLocation } from './outline';
import fixtures from './outline.fixtures.json';

it('outlines actual user turns and recognized visible stage contexts, not tools or fabricated reviewer stages', () => {
  const messages: Message[] = [
    { id: 'u', role: 'user', text: '{"keep":"literal"}\n\n**my text**' },
    { id: 'a', role: 'assistant', text: 'Review complete' },
    { id: 't', role: 'tool', text: 'Review complete', toolName: 'stage' },
    {
      id: 'stage',
      role: 'user',
      source: 'workflow',
      text: 'Stage instructions',
      workflow: {
        stage: 'research',
        ticket: { key: 'PROJ-9', summary: 'Real ticket', description: '' },
      },
    },
  ];

  const items = conversationOutline(
    conversationMessages(messages),
    DEFAULT_WORKFLOW.stages.map(({ id, name }) => ({ id, name })),
  );

  expect(items).toEqual([
    { index: 0, kind: 'user', label: 'User: {"keep":"literal"} **my text**' },
    { index: 3, kind: 'stage', label: 'Workflow · Research: PROJ-9: Real ticket' },
  ]);
  expect(messages[0]?.text).toBe('{"keep":"literal"}\n\n**my text**');
});

it('omits compaction system rows from the outline', () => {
  const items = conversationOutline([
    { id: 'u1', role: 'user', text: 'Before compaction' },
    { id: '2:compacted', role: 'system', text: 'Conversation compacted' },
    { id: 'u2', role: 'user', text: 'After compaction' },
  ]);

  expect(items).toEqual([
    { index: 0, kind: 'user', label: 'User: Before compaction' },
    { index: 2, kind: 'user', label: 'User: After compaction' },
  ]);
});

it('bounds previews without changing message bodies', () => {
  const items = conversationOutline([
    { id: 'long', role: 'user', text: 'x'.repeat(1000) },
    { id: 'empty', role: 'user', text: '   ' },
  ]);

  expect(items[0]?.label).toBe(`User: ${'x'.repeat(100)}…`);
  expect(items[1]?.label).toBe('User: Empty message');
});

it('exposes native message anchor controls, current location, and current-snapshot scope', () => {
  const html = renderToStaticMarkup(
    <ConversationOutline
      items={[{ index: 3, kind: 'user', label: 'User: literal' }]}
      anchorPrefix="thread"
      active="thread-3"
      onNavigate={() => {}}
    />,
  );

  expect(html).toContain('Conversation outline (current snapshot)');
  expect(html).toContain('aria-controls="thread-3"');
  expect(html).toContain('aria-current="location"');
  expect(
    renderToStaticMarkup(
      <ConversationOutline items={[]} anchorPrefix="empty" active="" onNavigate={() => {}} />,
    ),
  ).toBe('');
});

it('leads with a mark for older messages while some wait, even before any turn is listed', () => {
  const outline = (earlier?: { loading: boolean; show: () => void }) =>
    renderToStaticMarkup(
      <ConversationOutline
        items={[]}
        anchorPrefix="thread"
        active=""
        onNavigate={() => {}}
        earlier={earlier}
      />,
    );

  const html = outline({ loading: false, show: () => {} });

  expect(html).toContain('aria-label="Show earlier messages"');
  expect(html).toContain('outline-mark-earlier');
  expect(html).not.toContain('aria-controls');
  expect(outline()).toBe('');
});

it('tracks the nearest preceding visible outline anchor and handles an empty snapshot', () => {
  const anchors = [
    { id: 'one', top: -400 },
    { id: 'two', top: 20 },
    { id: 'three', top: 300 },
  ];

  const top = (anchor: (typeof anchors)[number]) => anchor.top;
  const measured: string[] = [];

  expect(outlineLocation(anchors, top, 32, false)).toBe('two');
  expect(outlineLocation(anchors, top, -500, false)).toBe('one');
  expect(outlineLocation([], top, 32, false)).toBe('');
  expect(outlineLocation([], top, 32, true)).toBe('');

  expect(
    outlineLocation(
      anchors,
      (anchor) => {
        measured.push(anchor.id);

        return anchor.top;
      },
      1000,
      false,
    ),
  ).toBe('three');
  expect(measured).toEqual(['three']);
});

it('marks the last turn at the latest output, even when it starts below the threshold', () => {
  const anchors = [
    { id: 'one', top: -400 },
    { id: 'two', top: 20 },
    { id: 'three', top: 300 },
  ];

  expect(outlineLocation(anchors, (anchor) => anchor.top, 32, true)).toBe('three');
});

it('resumes following within 96 pixels of the bottom', () => {
  expect(atLatest({ scrollHeight: 2000, clientHeight: 500, scrollTop: 1403 })).toBe(false);
  expect(atLatest({ scrollHeight: 2000, clientHeight: 500, scrollTop: 1404 })).toBe(true);
  expect(atLatest({ scrollHeight: 200, clientHeight: 500, scrollTop: 0 })).toBe(true);
});

it.each(fixtures.map((fixture) => [fixture.name, fixture] as const))(
  'outlines %s as the native apps do',
  (_name, { messages, stages, outline }) => {
    expect<{ index: number; kind: string; label: string }[]>(
      conversationOutline(
        messages.map((message) => MessageSchema.parse(message)),
        stages,
      ),
    ).toEqual(outline);
  },
);
