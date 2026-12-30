import { expect, it } from 'bun:test';

import { renderToStaticMarkup } from 'react-dom/server';

import { PiForkPanel } from './PiForkPanel';

const fork = {
  id: 'a'.repeat(64),
  messageCount: 240,
  command: "cd '/private/context' && pi --session '/private/resume.jsonl'",
};

const props = {
  ticketKey: 'PROJ-42',
  busy: false,
  copyStatus: 'idle' as const,
  onFork: () => {},
  onCopy: () => {},
};

it('offers only export, download and explicit command copy with selectable fallback', () => {
  let copies = 0;

  const html = renderToStaticMarkup(
    <PiForkPanel
      {...props}
      fork={fork}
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
    renderToStaticMarkup(<PiForkPanel {...props} fork={fork} copyStatus="manual" />),
  ).toContain('Select and copy the command above');
  expect(
    renderToStaticMarkup(<PiForkPanel {...props} fork={fork} copyStatus="copied" />),
  ).toContain('Copied. Run it in your terminal');
});

it('offers one session at a time, another after a failure, and a newer one once made', () => {
  const ready = renderToStaticMarkup(<PiForkPanel {...props} />);

  expect(ready).toContain('Create Pi session');
  expect(ready).not.toContain('disabled=""');
  expect(ready).not.toContain('Session ready');

  expect(renderToStaticMarkup(<PiForkPanel {...props} busy />)).toMatch(
    /<button[^>]*disabled=""[^]*Preparing…/,
  );

  const lost = renderToStaticMarkup(<PiForkPanel {...props} error="Network error." />);

  expect(lost).toContain('Network error.');
  expect(lost).toContain('Try again');
  expect(lost).not.toMatch(/<button[^>]*disabled=""/);

  expect(renderToStaticMarkup(<PiForkPanel {...props} fork={fork} />)).toContain('Fork again');
});
