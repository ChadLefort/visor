/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { useQuery } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { GithubLabelChange } from '@visor/shared/github';
import { renderComponent } from '@visor/testing/render.fixture';
import { toastViews } from '@visor/ui/toast';

import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import { PullLabels } from './PullLabels';
import { pullOptions } from './queries';

const PULL = '/api/github/pulls/owner/repository/1';
const NAMES = ['bug', 'docs', 'needs review'];

const repositoryLabels = [
  { name: 'bug', color: 'd73a4a' },
  { name: 'docs', color: '0075ca', description: 'Words, not code' },
  { name: 'needs review' },
];

// GitHub's side held open: each read and each change waits until the test answers it, so a test can
// look at the page while gh is still working and answer in whatever order it likes.
const heldBackend = (initial: string[]) => {
  const on = new Set(initial);
  const held: { label: string; settle: (outcome: 'ok' | 'fail') => void }[] = [];
  const state = { holdReads: false };

  const hold = (label: string) =>
    new Promise<'ok' | 'fail'>((settle) => {
      held.push({ label, settle });
    });

  const handleRequest = async (request: Request) => {
    const url = new URL(request.url);

    if (url.pathname === '/api/github/repos/owner/repository/labels')
      return Response.json(repositoryLabels);

    if (url.pathname === PULL) {
      // What GitHub had when the read started, however late it's answered.
      const labels = repositoryLabels.filter(({ name }) => on.has(name));

      if (state.holdReads) await hold('read');

      return Response.json({ pull: { labels } });
    }

    if (url.pathname !== `${PULL}/labels` || request.method !== 'POST') return undefined;

    const change = (await request.json()) as GithubLabelChange;

    if ((await hold(`${change.action} ${change.name}`)) === 'fail')
      return Response.json({ error: 'Label update failed.' }, { status: 502 });

    if (change.action === 'add') on.add(change.name);
    else on.delete(change.name);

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

  return { handleRequest, state, held, on, answer };
};

// The labels the pull request has, as the page reads them.
const LabelledPull = () => {
  const pull = useQuery(pullOptions('owner/repository', 1));

  return (
    <PullLabels
      repository="owner/repository"
      number={1}
      labels={pull.data?.pull.labels ?? []}
      editable
    />
  );
};

// A row by its label, which reads its description after it.
const option = (name: string) => screen.getByRole('option', { name: new RegExp(`^${name}`) });

// A refused change says so in an error toast, with the service's reason under it.
const refused = (title: string, detail: string) =>
  waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({ kind: 'error', title, detail }),
    ),
  );

const renderHeld = async (initial: string[]) => {
  const backend = heldBackend(initial);

  const rendered = renderComponent(<LabelledPull />, {
    wrapper: PreferencesProvider,
    handleRequest: backend.handleRequest,
  });

  if (initial.length) await screen.findByText(initial[0] ?? '');

  await rendered.user.click(await screen.findByRole('button', { name: 'Edit labels' }));
  await screen.findByRole('option', { name: 'bug' });

  const isSelected = (name: string) => option(name).getAttribute('aria-selected') === 'true';

  // The labels the page shows beside the pull request, outside the picker.
  const listed = () => {
    const section = screen.getByRole('heading', { name: 'Labels' }).closest('section');

    return section ? NAMES.filter((name) => within(section).queryByText(name)) : [];
  };

  return { ...rendered, backend, isSelected, listed };
};

it('puts a label on the moment it is picked, before GitHub answers', async () => {
  const { user, backend, isSelected, listed } = await renderHeld([]);

  await user.click(option('bug'));

  expect(isSelected('bug')).toBe(true);
  expect(listed()).toEqual(['bug']);
  expect(backend.held.map((entry) => entry.label)).toEqual(['add bug']);
  // The search keeps focus and points assistive technology at the row it just picked.
  expect(
    screen.getByRole('searchbox', { name: 'Filter labels' }).getAttribute('aria-activedescendant'),
  ).toBe(option('bug').id);

  await backend.answer('add bug');
  await waitFor(() => expect(backend.held).toEqual([]));
  expect(isSelected('bug')).toBe(true);
  expect(listed()).toEqual(['bug']);
});

it('takes a label off the moment it is unpicked', async () => {
  const { user, backend, isSelected, listed } = await renderHeld(['docs']);

  expect(isSelected('docs')).toBe(true);
  await user.click(option('docs'));

  expect(isSelected('docs')).toBe(false);
  expect(listed()).toEqual([]);

  await backend.answer('remove docs');
  await waitFor(() => expect(backend.on).toEqual(new Set()));
  expect(isSelected('docs')).toBe(false);
});

it('rolls back only the change GitHub refused, naming the label, with the picker and its search kept', async () => {
  const { user, backend, isSelected, listed } = await renderHeld(['docs']);
  const input = screen.getByRole<HTMLInputElement>('searchbox', { name: 'Filter labels' });

  act(() => input.focus());
  fireEvent.input(input, { target: { value: 's' } });
  await waitFor(() => expect(screen.queryByRole('option', { name: 'bug' })).toBeNull());

  await user.click(option('docs'));
  await user.click(option('needs review'));
  expect(listed()).toEqual(['needs review']);

  await backend.answer('remove docs', 'fail');
  await refused("Couldn't remove the docs label", 'Label update failed.');
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(isSelected('docs')).toBe(true);
  expect(isSelected('needs review')).toBe(true);
  expect(listed()).toEqual(['docs', 'needs review']);
  expect(input.value).toBe('s');

  await backend.answer('add needs review');
  await waitFor(() => expect(backend.on).toEqual(new Set(['docs', 'needs review'])));
  expect(isSelected('needs review')).toBe(true);
});

it('names a label GitHub would not add', async () => {
  const { user, backend, isSelected, listed } = await renderHeld([]);

  await user.click(option('bug'));
  await backend.answer('add bug', 'fail');

  await refused("Couldn't add the bug label", 'Label update failed.');
  expect(isSelected('bug')).toBe(false);
  expect(listed()).toEqual([]);
});

it('keeps quick picks in order, past a read of the pull request that started before them', async () => {
  const { user, backend, queryClient, isSelected, listed } = await renderHeld([]);

  await user.click(option('bug'));
  await user.click(option('docs'));
  await user.click(option('bug'));

  expect(isSelected('bug')).toBe(false);
  expect(isSelected('docs')).toBe(true);
  expect(listed()).toEqual(['docs']);
  // One change at a time, in the order picked, so GitHub ends on the last choice.
  expect(backend.held.map((entry) => entry.label)).toEqual(['add bug']);

  // A read from before any change lands first, with GitHub's old answer.
  backend.state.holdReads = true;
  void queryClient.refetchQueries({ queryKey: pullOptions('owner/repository', 1).queryKey });
  await backend.answer('read');
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  expect(isSelected('docs')).toBe(true);
  expect(listed()).toEqual(['docs']);

  await backend.answer('add bug');
  expect(isSelected('bug')).toBe(false);
  await backend.answer('add docs');
  await backend.answer('remove bug');
  await backend.answer('read');

  await waitFor(() => expect(backend.held).toEqual([]));
  expect(backend.on).toEqual(new Set(['docs']));
  expect(isSelected('bug')).toBe(false);
  expect(isSelected('docs')).toBe(true);
  expect(listed()).toEqual(['docs']);
});
