import { expect, it } from 'bun:test';

import { renderToStaticMarkup } from 'react-dom/server';

import { PiForkPanel } from './PiForkPanel';

const fork = {
  id: 'a'.repeat(64),
  ticketKey: 'PROJ-42',
  checkpointId: 'checkpoint',
  createdAt: '2026-01-01T00:00:00.000Z',
  contextScope: 'main-current-context' as const,
  messageCount: 240,
  sha256: 'b'.repeat(64),
  bytes: 1024,
};

const command = {
  forkId: fork.id,
  cwd: '/private/context',
  contextOnly: true as const,
  command: "cd '/private/context' && pi --session '/private/resume.jsonl'",
};

const props = {
  preparation: { checkpointId: 'checkpoint' },
  busy: false,
  forkAttempted: false,
  canRefresh: false,
  copyStatus: 'idle' as const,
  onRefresh: () => {},
  onFork: () => {},
  onCopy: () => {},
};

it('offers only export, download and explicit command copy with selectable fallback', () => {
  let copies = 0;

  const html = renderToStaticMarkup(
    <PiForkPanel
      {...props}
      fork={fork}
      command={command}
      onCopy={() => {
        copies++;
      }}
    />,
  );

  expect(copies).toBe(0);
  expect(html).toContain('role="status">Session ready · 240 messages.');
  expect(html).not.toContain('Create Pi session');
  expect(html).not.toContain('Preparing…');
  expect(html).not.toContain('Pi session ready');
  expect(html).toContain('Download session');
  expect(html).toContain('Copy command');
  expect(html).toContain('<textarea');
  expect(html.toLowerCase()).toContain('readonly');
  expect(html).toContain('pi --session');
  expect(html).toContain('computer hosting the app');
  expect(html).toContain('not a sandbox');
  expect(html).toContain('The app keeps running');
  expect(html).toContain('changes do not sync back');
  expect(html).toContain('download stays unchanged');
  expect(html).toContain('stop the task in the app and verify its work and cleanup have finished');
  expect(html).toContain('Don’t let both sessions write there');
  expect(html).toContain('What’s copied');
  expect(
    renderToStaticMarkup(<PiForkPanel {...props} command={command} copyStatus="manual" />),
  ).toContain('Select and copy the command above');
  expect(
    renderToStaticMarkup(<PiForkPanel {...props} command={command} copyStatus="copied" />),
  ).toContain('Copied. Run it in your terminal');
});

it('disables unavailable or exhausted create attempts and removes the action after success', () => {
  const ready = renderToStaticMarkup(<PiForkPanel {...props} />);

  expect(ready).toContain('Create Pi session');
  expect(ready).not.toContain('disabled=""');
  expect(ready).not.toContain('Session ready');

  for (const state of [
    { preparation: undefined },
    { busy: true, forkAttempted: true },
    { forkAttempted: true, error: 'Session creation failed.' },
  ]) {
    const html = renderToStaticMarkup(<PiForkPanel {...props} {...state} />);

    expect(html).toMatch(/<button[^>]*disabled=""/);
    expect(html).not.toContain('Download session');
  }

  const created = renderToStaticMarkup(<PiForkPanel {...props} fork={fork} forkAttempted />);

  expect(created).toContain('Session ready · 240 messages.');
  expect(created).toContain('Download session');
  expect(created).not.toContain('<button');
});

it('retries a lost response and offers the latest conversation once it moves on', () => {
  const lost = renderToStaticMarkup(
    <PiForkPanel {...props} forkAttempted retryable error="Network error." />,
  );

  expect(lost).toContain('Try again');
  expect(lost).not.toMatch(/<button[^>]*disabled=""/);

  const outdated = renderToStaticMarkup(
    <PiForkPanel {...props} fork={fork} forkAttempted outdated />,
  );

  expect(outdated).toContain('Download session');
  expect(outdated).toContain('Fork the latest conversation');
});
