import { describe, expect, it } from 'bun:test';

import { fixMessage, parseReport, reportFindings, severityTone } from './council-findings';

// A reviewer's answer in the form the co-review council asks for.
const REVIEW = `## Code Review: uncommitted changes -> main

### Findings
- [ ] **Critical** \`src/server/auth.ts:42\` The token check runs after the write, so an
  unauthenticated request still saves. Move the check first. (Source: Worker 1)

- [ ] **Important** \`src/web/Card.tsx:10\` The effect never cleans up its timer. (Source: Multiple)

### Limitations
Worker 2 failed before it read the tests.`;

describe('parseReport', () => {
  it('pulls findings out of the Markdown around them, in order', () => {
    const blocks = parseReport(REVIEW);

    expect(blocks.map((block) => block.kind)).toEqual(['markdown', 'findings', 'markdown']);

    expect(reportFindings(blocks)).toEqual([
      {
        index: 0,
        severity: 'Critical',
        path: 'src/server/auth.ts:42',
        text: 'The token check runs after the write, so an unauthenticated request still saves. Move the check first.',
        source: 'Worker 1',
      },
      {
        index: 1,
        severity: 'Important',
        path: 'src/web/Card.tsx:10',
        text: 'The effect never cleans up its timer.',
        source: 'Multiple',
      },
    ]);

    expect(blocks[2]).toEqual({
      kind: 'markdown',
      at: 2,
      text: '\n### Limitations\nWorker 2 failed before it read the tests.',
    });
  });

  it('reads a finding with no path or source, and one without a tick box', () => {
    const findings = reportFindings(
      parseReport('- [x] **Minor** Rename the helper.\n- **Important**: The cache never expires.'),
    );

    expect(findings).toEqual([
      { index: 0, severity: 'Minor', text: 'Rename the helper.' },
      { index: 1, severity: 'Important', text: 'The cache never expires.' },
    ]);
  });

  it('leaves a report with nothing it reads as findings as Markdown', () => {
    const text = 'No verified in-scope issues.\n\n- **Strengths** The tests cover the new route.';

    expect(parseReport(text)).toEqual([{ kind: 'markdown', at: 0, text }]);
  });
});

it('tones Critical as danger, Important as a warning and the rest muted', () => {
  expect(['Critical', 'important', 'Minor'].map(severityTone)).toEqual([
    'danger',
    'warning',
    'muted',
  ]);
});

it('asks to fix the ticked findings as the reviewer wrote them', () => {
  const [first] = reportFindings(parseReport(REVIEW));

  expect(fixMessage('co-review', first ? [first] : [])).toBe(
    [
      'Fix these findings from the co-review council:',
      '',
      '- **Critical** `src/server/auth.ts:42` The token check runs after the write, so an unauthenticated request still saves. Move the check first. (Source: Worker 1)',
    ].join('\n'),
  );
});
