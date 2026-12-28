/** @vitest-environment happy-dom */
import { expect, it, spyOn } from 'bun:test';

import { screen, within } from '@testing-library/react';
import type { CouncilRun } from '@visor/shared/agents/council';
import type { Message } from '@visor/shared/chats/transcript';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { testQueryClient } from '@visor/testing/render.fixture';
import { useEffect, useState } from 'react';
import type { FC } from 'react';

import { MessageItem } from '~/web/conversation/messages/MessageItem';
import { QuoteProvider, useMessageQuote } from '~/web/conversation/QuoteContext';
import { snapshotKey } from '~/web/data/query-keys';
import { renderWebComponent } from '~/web/testing/render.fixture';

const TICKET = 'chat-review';

const REVIEW = `## Code Review: uncommitted changes -> main

### Findings
- [ ] **Critical** \`src/server/auth.ts:42\` The token check runs after the write. (Source: Worker 1)
- [ ] **Important** \`src/web/Card.tsx:10\` The effect never cleans up its timer. (Source: Multiple)`;

const message: Message = {
  id: 'report-1',
  role: 'user',
  source: 'agent',
  text: REVIEW,
  council: { run: 'run-1', name: 'co-review' },
};

const run = (reviews: CouncilRun['reviews']): CouncilRun => ({
  id: 'run-1',
  council: 'co-review',
  request: 'uncommitted',
  mode: 'review',
  phase: 'done',
  members: [],
  reviews,
  startedAt: 0,
});

const Composer: FC = () => {
  const onWrite = useMessageQuote()?.onWrite;
  const [written, setWritten] = useState('');

  useEffect(() => onWrite?.(setWritten), [onWrite]);

  return <output aria-label="Composer">{written}</output>;
};

const render = (reviews: CouncilRun['reviews'], shown = message, notes?: string[]) => {
  const queryClient = testQueryClient();

  queryClient.setQueryData(snapshotKey(TICKET), {
    council: { runs: [{ ...run(reviews), ...(notes ? { notes } : {}) }] },
  });

  return renderWebComponent(
    <QuoteProvider>
      <MessageItem ticketKey={TICKET} message={shown} />
      <Composer />
    </QuoteProvider>,
    { queryClient },
  );
};

it('lists the findings to tick, and Fix puts the ticked ones in the composer', async () => {
  const { user } = await render([{ number: 1, text: REVIEW }]);

  expect(screen.getByText('Council: co-review')).toBeTruthy();
  expect(screen.getByText('src/server/auth.ts:42')).toBeTruthy();
  expect(screen.getByText('Critical').className).toContain('badge-danger');
  expect(screen.getByText('Important').className).toContain('badge-warning');

  await user.click(screen.getByRole('checkbox', { name: /The effect never cleans up/ }));
  await user.click(screen.getByRole('button', { name: 'Fix 1 finding' }));

  expect(screen.getByRole('status', { name: 'Composer' }).textContent).toBe(
    [
      'Fix these findings from the co-review council:',
      '',
      '- **Critical** `src/server/auth.ts:42` The token check runs after the write. (Source: Worker 1)',
    ].join('\n'),
  );
});

it('gives each reviewer a tab, and shows a review without findings as written', async () => {
  const reviews = [
    { number: 1, text: REVIEW },
    { number: 2, text: 'No verified in-scope issues.' },
  ];

  const text = reviews.map((review) => `## Reviewer ${review.number}\n\n${review.text}`);

  const { user } = await render(reviews, {
    ...message,
    text: text.join('\n\n'),
  });

  expect(screen.queryByRole('heading', { name: 'Reviewer 1' })).toBeNull();
  expect(screen.getAllByRole('checkbox')).toHaveLength(2);

  await user.click(screen.getByRole('tab', { name: 'Reviewer 2' }));

  const panel = screen.getByRole('tabpanel');

  expect(within(panel).getByText('No verified in-scope issues.')).toBeTruthy();
  expect(within(panel).queryByRole('button', { name: /^Fix/ })).toBeNull();
});

it('says what a VM changed under the review, and not twice when the message has it', async () => {
  const left = 'Reviewer on gemini-4-neon left out.';
  const swapped = 'Worker 1 and Worker 2: This chat’s own model.';
  const errors = spyOn(console, 'error');
  const { unmount } = await render([{ number: 1, text: REVIEW }], message, [left, left, swapped]);

  expect(screen.getByText(VM_WORDS.council)).toBeTruthy();
  expect(screen.getAllByText(left)).toHaveLength(2);
  expect(screen.getByText(swapped)).toBeTruthy();
  expect(errors.mock.calls.flat().join(' ')).not.toContain('same key');
  errors.mockRestore();
  unmount();

  await render([], { ...message, text: `Every reviewer failed.\n\n- ${left}` }, [left]);
  expect(screen.getAllByText(left)).toHaveLength(1);
});

it('shows what failed when no reviewer answered', async () => {
  const failed: Message = {
    ...message,
    text: '- Worker 1: It stopped before it answered.\n- Worker 2: It ended without an answer.',
  };

  const queryClient = testQueryClient();

  queryClient.setQueryData(snapshotKey(TICKET), { council: { runs: [run([])] } });
  await renderWebComponent(<MessageItem ticketKey={TICKET} message={failed} />, { queryClient });

  expect(screen.getByText('Worker 1: It stopped before it answered.')).toBeTruthy();
  expect(screen.getByText('Worker 2: It ended without an answer.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Fix/ })).toBeNull();
});
