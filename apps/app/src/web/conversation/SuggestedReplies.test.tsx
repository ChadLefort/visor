/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';

import { DashboardSearchSchema } from '~/web/router/search';
import { renderWebComponent } from '~/web/testing/render.fixture';

import {
  keptOffer,
  seedSuggestedReplies,
  suggestedRepliesBackend,
  SuggestedRepliesFixture,
} from './SuggestedReplies.fixture';

const replies = () =>
  [
    ...(screen
      .queryByRole('toolbar', { name: 'Suggested replies' })
      ?.querySelectorAll('.suggested-reply') ?? []),
  ].map((button) => button.textContent);

const card = () => screen.getByRole('toolbar', { name: 'Suggested replies' });

const open = async (
  fixture: { withoutQuestion?: boolean; kept?: boolean; dismissed?: string } = {},
) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false } },
  });

  const backend = suggestedRepliesBackend();

  seedSuggestedReplies(queryClient);

  const view = await renderWebComponent(<SuggestedRepliesFixture {...fixture} />, {
    queryClient,
    validateSearch: DashboardSearchSchema,
    handleRequest: backend.handleRequest,
  });

  return { ...view, backend };
};

it('shows only the latest turn’s replies, and a click sends exactly that one', async () => {
  const { user, backend } = await open();

  expect(replies()).toEqual(['Add a test first', 'Open the pull request', 'Stop here']);

  await user.click(
    within(screen.getByRole('toolbar', { name: 'Suggested replies' })).getByRole('button', {
      name: 'Open the pull request',
    }),
  );
  await waitFor(() => expect(replies()).toEqual([]));
  await waitFor(() => expect(backend.sent).toHaveLength(1));
  expect(backend.sent).toEqual(['Open the pull request']);

  const transcript = screen.getByRole('region', { name: 'Conversation messages' });

  await waitFor(() => expect(within(transcript).getByText('Open the pull request')).toBeTruthy());
  expect(replies()).toEqual([]);
});

it('heads the replies with the question they answer', async () => {
  await open();

  expect(within(card()).getByRole('heading', { level: 3 }).textContent).toBe(
    'Tests or a pull request next?',
  );
  // A screen reader hears the question with the replies, which keep their own name.
  expect(document.getElementById(card().getAttribute('aria-describedby') ?? '')?.textContent).toBe(
    'Tests or a pull request next?',
  );
});

it('falls back to a plain heading when an offer omits question', async () => {
  await open({ withoutQuestion: true });

  expect(within(card()).getByRole('heading', { level: 3 }).textContent).toBe('Suggested replies');
  expect(replies()).toEqual(['Add a test first', 'Open the pull request', 'Stop here']);
});

it('moves to the next reply with the arrow key, and Enter sends the one in focus', async () => {
  const { user, backend } = await open();
  const [first] = within(card()).getAllByRole('button');

  act(() => first?.focus());
  await user.keyboard('{ArrowRight}');
  expect(document.activeElement?.textContent).toBe('Open the pull request');
  // Going back is checked in Chrome: happy-dom's walk to the previous control misses it.
  await user.keyboard('{Enter}');
  await waitFor(() => expect(backend.sent).toEqual(['Open the pull request']));
});

it('dismisses the offer from its corner for every device, without sending anything', async () => {
  const { user, backend } = await open();

  expect(replies()).toEqual(['Add a test first', 'Open the pull request', 'Stop here']);

  await user.click(screen.getByRole('button', { name: 'Dismiss suggested replies' }));
  await waitFor(() =>
    expect(screen.queryByRole('toolbar', { name: 'Suggested replies' })).toBeNull(),
  );
  await waitFor(() => expect(backend.dismissed).toEqual(['latest-offer']));
  expect(backend.sent).toEqual([]);
});

it('shows no replies another device dismissed, but an older dismissal leaves the latest', async () => {
  const { unmount } = await open({ dismissed: 'latest-offer' });

  expect(screen.queryByRole('toolbar', { name: 'Suggested replies' })).toBeNull();
  unmount();
  await open({ dismissed: 'first-offer' });
  expect(replies()).toEqual(['Add a test first', 'Open the pull request', 'Stop here']);
});

it('keeps replies offered before the answer for under it, once the turn ends', async () => {
  const { user } = await open({ kept: true });

  expect(replies()).toEqual([]);
  expect(screen.queryByText(/Tool call blocked/)).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Finish the turn' }));

  const answer = await screen.findByText(keptOffer.answer);

  expect(replies()).toEqual(keptOffer.replies);
  expect(within(card()).getByRole('heading', { level: 3 }).textContent).toBe(keptOffer.question);
  expect(answer.compareDocumentPosition(card()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
