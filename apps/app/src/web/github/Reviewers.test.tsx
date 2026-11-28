/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { useQuery } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { GithubReviewer, GithubReviewerChange } from '@visor/shared/github';
import { renderComponent } from '@visor/testing/render.fixture';
import { toastViews } from '@visor/ui/toast';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import { pullOptions } from './queries';
import { Reviewers } from './Reviewers';

const PULL = '/api/github/pulls/owner/repository/1';

const candidates = Array.from({ length: 40 }, (_, index) => ({
  login: `reviewer-${index}`,
  name: `Person ${index}`,
  suggested: index === 0,
}));

// GitHub's side: who's been asked, and whether the next request fails.
const reviewerBackend = () => {
  const requested = new Map<string, GithubReviewer>();
  const state = { failing: false };

  const handleRequest = async (request: Request) => {
    const url = new URL(request.url);

    if (url.pathname === PULL) return Response.json({ reviewers: [...requested.values()] });

    if (url.pathname === `${PULL}/reviewer-candidates`) {
      const query = url.searchParams.get('q') ?? '';

      return Response.json(candidates.filter((person) => person.login.includes(query)));
    }

    if (url.pathname !== `${PULL}/reviewers` || request.method !== 'POST') return undefined;

    if (state.failing) return Response.json({ error: 'Reviewer update failed.' }, { status: 502 });

    const change = (await request.json()) as GithubReviewerChange;

    if (change.action === 'request')
      requested.set(change.login, { login: change.login, state: 'requested' });
    else requested.delete(change.login);

    return Response.json({ ok: true });
  };

  return { handleRequest, state };
};

// The reviewers the pull request has, as the page reads them.
const PullReviewers = () => {
  const pull = useQuery(pullOptions('owner/repository', 1));

  return (
    <Reviewers
      repository="owner/repository"
      number={1}
      reviewers={pull.data?.reviewers ?? []}
      review="none"
      author="author"
      open
    />
  );
};

// A refused change says so in an error toast, with the service's reason under it.
const refused = (title: string, detail: string) =>
  waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({ kind: 'error', title, detail }),
    ),
  );

it('keeps reviewers selected across searches, says what failed, and closes on an outside click', async () => {
  const backend = reviewerBackend();

  const { user } = renderComponent(<PullReviewers />, {
    wrapper: PreferencesProvider,
    handleRequest: backend.handleRequest,
  });

  const option = (login: string) => screen.findByRole('option', { name: login });

  const selected = (login: string, value: boolean) =>
    waitFor(async () =>
      expect((await option(login)).getAttribute('aria-selected')).toBe(String(value)),
    );

  // Replaces the whole search in one input event, as selecting it and pasting over it does. React
  // Aria blurs the field virtually as the list takes focus, which user-event's typing would turn
  // into a change event in the middle of React's commit.
  const search = async (text: string) => {
    const input = screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search people' });

    act(() => input.focus());
    fireEvent.input(input, { target: { value: text } });
    await option(text);
  };

  await user.click(await screen.findByRole('button', { name: 'Request a reviewer' }));
  await search('reviewer-0');
  await user.click(await option('reviewer-0'));
  await selected('reviewer-0', true);

  await user.hover(await option('reviewer-0'));
  await waitFor(async () =>
    expect((await option('reviewer-0')).hasAttribute('data-hovered')).toBe(true),
  );
  await search('reviewer-39');
  await user.click(await option('reviewer-39'));
  await selected('reviewer-39', true);
  await search('reviewer-0');
  await selected('reviewer-0', true);
  await user.click(await option('reviewer-0'));
  await selected('reviewer-0', false);

  backend.state.failing = true;
  await search('reviewer-38');
  await user.click(await option('reviewer-38'));
  await refused("Couldn't ask reviewer-38 to review", 'Reviewer update failed.');
  await selected('reviewer-38', false);

  await user.click(document.body);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

// GitHub's side held open: each read and each change waits until the test answers it, so a test can
// look at the page while gh is still working and answer in whatever order it likes.
const heldBackend = (initial: string[]) => {
  const requested = new Set(initial);
  const held: { label: string; settle: (outcome: 'ok' | 'fail') => void }[] = [];
  const state = { holdReads: false };

  const hold = (label: string) =>
    new Promise<'ok' | 'fail'>((settle) => {
      held.push({ label, settle });
    });

  const handleRequest = async (request: Request) => {
    const url = new URL(request.url);

    if (url.pathname === `${PULL}/reviewer-candidates`) {
      const query = url.searchParams.get('q') ?? '';

      return Response.json(
        ['ada', 'grace', 'linus']
          .filter((login) => login.includes(query))
          .map((login) => ({ login, suggested: login === 'ada' })),
      );
    }

    if (url.pathname === PULL) {
      // What GitHub had when the read started, however late it's answered.
      const reviewers = [...requested].map((login) => ({ login, state: 'requested' }));

      if (state.holdReads) await hold('read');

      return Response.json({ reviewers });
    }

    if (url.pathname !== `${PULL}/reviewers` || request.method !== 'POST') return undefined;

    const change = (await request.json()) as GithubReviewerChange;

    if ((await hold(`${change.action} ${change.login}`)) === 'fail')
      return Response.json({ error: 'Reviewer update failed.' }, { status: 502 });

    if (change.action === 'request') requested.add(change.login);
    else requested.delete(change.login);

    return Response.json({ ok: true });
  };

  /** Waits for GitHub to be asked `label`, then answers it. */
  const answer = async (label: string, outcome: 'ok' | 'fail' = 'ok') => {
    await waitFor(() => expect(held.map((entry) => entry.label)).toContain(label));

    const [entry] = held.splice(
      held.findIndex((item) => item.label === label),
      1,
    );

    entry?.settle(outcome);
  };

  return { handleRequest, state, held, requested, answer };
};

const renderHeld = async (initial: string[]) => {
  const backend = heldBackend(initial);

  const rendered = renderComponent(<PullReviewers />, {
    wrapper: PreferencesProvider,
    handleRequest: backend.handleRequest,
  });

  await rendered.user.click(await screen.findByRole('button', { name: 'Request a reviewer' }));
  await screen.findByRole('option', { name: 'ada' });

  const isSelected = (login: string) =>
    screen.getByRole('option', { name: login }).getAttribute('aria-selected') === 'true';

  // Who the page lists beside the pull request as asked, outside the picker, by the button that
  // takes each request back.
  const listed = () =>
    screen.queryByRole('list')
      ? within(screen.getByRole('list'))
          .getAllByRole('button', { name: /^Remove / })
          .map((button) => button.getAttribute('aria-label')?.replace('Remove ', ''))
      : [];

  return { ...rendered, backend, isSelected, listed };
};

it('shows a reviewer as asked the moment they are picked, before GitHub answers', async () => {
  const { user, backend, isSelected, listed } = await renderHeld([]);

  await user.click(screen.getByRole('option', { name: 'ada' }));

  expect(isSelected('ada')).toBe(true);
  expect(listed()).toEqual(['ada']);
  expect(backend.held.map((entry) => entry.label)).toEqual(['request ada']);
  // The search keeps focus and points assistive technology at the row it just picked.
  expect(
    screen.getByRole('searchbox', { name: 'Search people' }).getAttribute('aria-activedescendant'),
  ).toBe(screen.getByRole('option', { name: 'ada' }).id);

  await backend.answer('request ada');
  await waitFor(() => expect(backend.held).toEqual([]));
  expect(isSelected('ada')).toBe(true);
  expect(listed()).toEqual(['ada']);
});

it('takes a reviewer off the moment they are unpicked', async () => {
  const { user, backend, isSelected, listed } = await renderHeld(['ada']);

  await waitFor(() => expect(isSelected('ada')).toBe(true));
  await user.click(screen.getByRole('option', { name: 'ada' }));

  expect(isSelected('ada')).toBe(false);
  expect(listed()).toEqual([]);

  await backend.answer('remove ada');
  await waitFor(() => expect(backend.requested).toEqual(new Set()));
  expect(isSelected('ada')).toBe(false);
});

it('rolls back only the change GitHub refused, naming who, with the picker and its search kept', async () => {
  const { user, backend, isSelected, listed } = await renderHeld([]);
  const input = screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search people' });

  act(() => input.focus());
  fireEvent.input(input, { target: { value: 'a' } });
  await waitFor(() => expect(screen.queryByRole('option', { name: 'linus' })).toBeNull());

  await user.click(screen.getByRole('option', { name: 'ada' }));
  await user.click(screen.getByRole('option', { name: 'grace' }));
  expect(listed()).toEqual(['ada', 'grace']);

  await backend.answer('request ada', 'fail');
  await refused("Couldn't ask ada to review", 'Reviewer update failed.');
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(isSelected('ada')).toBe(false);
  expect(isSelected('grace')).toBe(true);
  expect(listed()).toEqual(['grace']);
  expect(input.value).toBe('a');

  await backend.answer('request grace');
  await waitFor(() => expect(backend.requested).toEqual(new Set(['grace'])));
  expect(isSelected('grace')).toBe(true);
});

it('keeps quick picks in order, past a read of the pull request that started before them', async () => {
  const { user, backend, queryClient, isSelected, listed } = await renderHeld([]);

  await user.click(screen.getByRole('option', { name: 'ada' }));
  await user.click(screen.getByRole('option', { name: 'grace' }));
  await user.click(screen.getByRole('option', { name: 'ada' }));

  expect(isSelected('ada')).toBe(false);
  expect(isSelected('grace')).toBe(true);
  expect(listed()).toEqual(['grace']);
  // One change at a time, in the order picked, so GitHub ends on the last choice.
  expect(backend.held.map((entry) => entry.label)).toEqual(['request ada']);

  // A read from before any change lands first, with GitHub's old answer.
  backend.state.holdReads = true;
  void queryClient.refetchQueries({ queryKey: pullOptions('owner/repository', 1).queryKey });
  await backend.answer('read');
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  expect(isSelected('grace')).toBe(true);
  expect(listed()).toEqual(['grace']);

  await backend.answer('request ada');
  expect(isSelected('ada')).toBe(false);
  await backend.answer('request grace');
  await backend.answer('remove ada');
  await backend.answer('read');

  await waitFor(() => expect(backend.held).toEqual([]));
  expect(backend.requested).toEqual(new Set(['grace']));
  expect(isSelected('ada')).toBe(false);
  expect(isSelected('grace')).toBe(true);
  expect(listed()).toEqual(['grace']);
});
