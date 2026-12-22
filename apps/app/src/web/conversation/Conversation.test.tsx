import { expect, it } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toolPresentation } from '@visor/shared/transcript/tool-presentation';
import type { ReactNode } from 'react';
import { renderToStaticMarkup as renderMarkup } from 'react-dom/server';
import * as yaml from 'yaml';

import { SESSION_KEY } from '~/web/data/query-keys';

import { MessageItem } from './messages/MessageItem';
import { skillReader } from './messages/skill-presentation';
import { ToolCallRow } from './tools/ToolActivity';
import { ToolOutput } from './tools/ToolOutput';

const renderToStaticMarkup = (node: ReactNode) => {
  const client = new QueryClient();

  client.setQueryData(SESSION_KEY, {
    authenticated: true,
    requiresAuth: true,
    owner: { id: 'owner-1', username: 'chell', name: 'Chell' },
  });

  return renderMarkup(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
};

it('renders Markdown from both sides, keeping the line breaks people type', () => {
  const assistant = renderToStaticMarkup(
    <MessageItem message={{ id: 'a', role: 'assistant', text: '## Result\n\n**Readable**' }} />,
  );

  expect(assistant).toContain('<h2>Result</h2>');
  expect(assistant).toContain('<strong>Readable</strong>');

  const text = '{"type":"doc","version":1,"content":[]}\n\nRun `bun test`\nthen **ship it**';
  const user = renderToStaticMarkup(<MessageItem message={{ id: 'u', role: 'user', text }} />);

  expect(user).toContain('Chell');
  expect(user).toContain('Run <code>bun test</code><br/>');
  expect(user).toContain('<strong>ship it</strong>');
  expect(user).not.toContain('Original ticket document');
});

it('keeps a closed call to one line, without mounting its output or any raw arguments', () => {
  const html = renderToStaticMarkup(
    <ToolCallRow
      message={{
        id: 'read',
        role: 'tool',
        toolName: 'read',
        toolArguments: '{"path":"bookshop-api/SKILL.md"}',
        text: JSON.stringify([{ type: 'text', text: '# API Skill\n\nUseful instructions' }]),
      }}
    />,
  );

  expect(html).not.toContain('Useful instructions');
  expect(html).not.toContain('<details open');

  const running = renderToStaticMarkup(
    <ToolCallRow
      message={{ id: 'write', role: 'tool', toolName: 'write', toolPhase: 'call', text: '' }}
      liveTool={{ id: 'write', name: 'write', arguments: '{', output: 'partial live output' }}
    />,
  );

  expect(running).toContain('running');
  expect(running).not.toContain('partial live output');

  const error = renderToStaticMarkup(
    <MessageItem
      message={{
        id: 'error',
        role: 'tool',
        toolName: 'read',
        text: 'Permission denied',
        error: true,
      }}
    />,
  );

  expect(error).toContain('tool-activity-error');
  expect(error).toContain('Permission denied');
});

it('opens a command to its directory and full text, and other tools to labelled fields', () => {
  const command = renderToStaticMarkup(
    <ToolOutput
      presentation={toolPresentation('bash', '{"command":"cd /tmp/a; ls -la"}', 'total 8')}
    />,
  );

  expect(command).toContain('/tmp/a $');
  expect(command).toContain('ls -la');
  expect(command).not.toContain('{&quot;command');

  const fields = renderToStaticMarkup(
    <ToolOutput
      presentation={toolPresentation('mcp__grafana__query', '{"since":"24h"}', 'Done.')}
    />,
  );

  expect(fields).toContain('<dt>since</dt><dd>24h</dd>');
});

it('shows a file that was read as code, never as Markdown', () => {
  const html = renderToStaticMarkup(
    <ToolOutput
      presentation={toolPresentation('read', '{"path":"src/login.py"}', '# where login goes')}
    />,
  );

  expect(html).toContain('# where login goes');
  expect(html).not.toContain('<h1>');
});

it('shows compact skill metadata and Markdown without exposing raw output', () => {
  const output =
    '---\nname: jira\ndescription: Read and update Jira issues safely.\n---\n# Jira instructions\n\n**Read the issue first.**';

  const html = renderToStaticMarkup(
    <ToolOutput
      presentation={toolPresentation(
        'read',
        JSON.stringify({ path: 'jira/SKILL.md' }),
        output,
        false,
        undefined,
        skillReader(yaml),
      )}
    />,
  );

  expect(html).toContain('<strong>jira</strong>');
  expect(html).toContain('class="skill-metadata"');
  expect(html).toContain('<h1>Jira instructions</h1>');
  expect(html).toContain('<strong>Read the issue first.</strong>');
  expect(html).not.toContain('<h2>name: jira');
  expect(html).not.toContain('activity-preview">---');
  expect(html).not.toContain('Raw output');
});

it('summarizes unknown JSON without exposing the raw payload', () => {
  const output = JSON.stringify({
    unknown: 'large hidden payload '.repeat(2000),
    nested: { detail: 'raw only' },
  });

  const html = renderToStaticMarkup(
    <ToolOutput presentation={toolPresentation('read_ticket', '{}', output)} />,
  );

  expect(html).toContain('Structured output recorded');
  expect(html).not.toContain('large hidden payload');
  expect(html).not.toContain('&quot;unknown&quot;');
});

it('shows an expanded skill command as the skill name with the request below it', () => {
  const text =
    '<skill name="pr-babysit" location="/s/pr-babysit/SKILL.md">\nReferences are relative to /s/pr-babysit.\n\n# Babysit\n</skill>\n\nwatch PR 12';

  const html = renderToStaticMarkup(<MessageItem message={{ id: 'u', role: 'user', text }} />);

  expect(html).toContain('Skill <strong class="mono">pr-babysit</strong>');
  expect(html).toContain('watch PR 12');
  expect(html).not.toContain('&lt;skill');
});

it('renders a compaction system row without owner attribution or error styling', () => {
  const html = renderToStaticMarkup(
    <MessageItem message={{ id: '4:compacted', role: 'system', text: 'Conversation compacted' }} />,
  );

  expect(html).toContain('system-message');
  expect(html).toContain('Conversation compacted');
  expect(html).not.toContain('system-error');
  expect(html).not.toContain('message-user');
  expect(html).not.toContain('Chell');
});
