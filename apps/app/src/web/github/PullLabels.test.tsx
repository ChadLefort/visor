/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { useQuery } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { GithubLabelChange } from '@visor/shared/github/github';
import { renderComponent } from '@visor/testing/render.fixture';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { heldAnswers, refused } from '~/web/shared/held-answers.fixture';

import { PullLabels } from './PullLabels';
import { pullOptions } from './queries';

const PULL = '/api/github/pulls/owner/repository/1';
const NAMES = ['bug', 'docs', 'needs review'];

const repositoryLabels = [
  { name: 'bug', color: 'd73a4a' },
  { name: 'docs', color: '0075ca', description: 'Words, not code' },
  { name: 'needs review' },
];

const heldBackend = (initial: string[]) => {
  const on = new Set(initial);
  const { held, hold, answer } = heldAnswers();

  const handleRequest = async (request: Request) => {
    const url = new URL(request.url);

    if (url.pathname === '/api/github/repos/owner/repository/labels') {
      return Response.json(repositoryLabels);
    }

    if (url.pathname === PULL) {
      const labels = repositoryLabels.filter(({ name }) => on.has(name));

      return Response.json({ pull: { labels } });
    }

    if (url.pathname !== `${PULL}/labels` || request.method !== 'POST') return undefined;

    const change = (await request.json()) as GithubLabelChange;

    if ((await hold(`${change.action} ${change.name}`)) === 'fail') {
      return Response.json({ error: 'Label update failed.' }, { status: 502 });
    }

    if (change.action === 'add') on.add(change.name);
    else on.delete(change.name);

    return Response.json({ ok: true });
  };

  return { handleRequest, held, on, answer };
};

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

const option = (name: string) => screen.getByRole('option', { name: new RegExp(`^${name}`) });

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
