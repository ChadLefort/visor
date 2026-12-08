/** @vitest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { act, screen, waitFor, within } from '@testing-library/react';
import type { LinkView } from '@visor/shared/link/link';

import { startHolder } from './start-hold';
import {
  glados,
  item,
  linkedToGlados,
  openTodos,
  projects,
  projectTodo,
  titleField,
} from './todos-page.fixture';

afterEach(() => expect(startHolder()).toBeUndefined());

it('choices beside Start save on the todo and start nothing', async () => {
  const page = await openTodos(`?todo=${projectTodo.id}`, {
    todos: [projectTodo],
    dashboard: { projects },
  });

  const trigger = await screen.findByRole('button', { name: /Workflow/ });
  const select = page.aria.createTester('Select', { root: trigger });

  await select.open();

  const chat = select.getOptions().find((option) => option.textContent === 'Chat');

  if (!chat) throw new Error('Chat is missing.');

  await page.click(chat);
  expect(await screen.findAllByRole('button', { name: 'Start chat' })).toHaveLength(1);
  expect(page.requests).toEqual([]);
  await page.click('Save');
  await waitFor(() => expect(page.requests).toHaveLength(1));
  expect(page.requests[0]?.path).toEndWith('/edit');
  expect(page.requests[0]?.body).toMatchObject({ start: { chat: true } });
});

it("says text an agent wrote goes as written while an edit keeps its words, and not once it's the owner's", async () => {
  const agents = item('a', { title: 'Plan it', notes: 'Use @workflow:research-only' });
  const page = await openTodos(`?todo=${agents.id}`, { todos: [agents] });
  const literal = () => screen.queryByText('Sent as written');

  expect(await screen.findByText('Sent as written')).toBeTruthy();

  const field = await waitFor(() => titleField(page, 'Plan it'));

  await page.user.clear(field);
  await page.user.type(field, 'Plan  it');
  expect(literal()).toBeTruthy();
  await page.click('Save');
  await waitFor(() => expect(document.querySelector('.form-modal')).toBeNull());
  await act(() => page.router.navigate({ to: '/todos', search: { todo: agents.id } }));
  expect(await screen.findByText('Sent as written')).toBeTruthy();

  const again = await waitFor(() => titleField(page, 'Plan  it'));

  await page.user.clear(again);
  await page.user.type(again, 'Plan it all');
  expect(literal()).toBeNull();
  await page.click('Save');
  await waitFor(() => expect(document.querySelector('.form-modal')).toBeNull());
  await act(() => page.router.navigate({ to: '/todos', search: { todo: agents.id } }));
  await screen.findAllByRole('button', { name: 'Start chat' });
  expect(literal()).toBeNull();
  expect(page.requests.map(({ body }) => body)).toMatchObject([
    { title: 'Plan  it', revision: 0 },
    { title: 'Plan it all', revision: 1 },
  ]);
});

it('says nothing of the kind for text the owner wrote', async () => {
  const mine = item('m', {
    title: 'Plan it',
    notes: 'Use @workflow:research-only',
    ownerWrote: true,
  });

  await openTodos(`?todo=${mine.id}`, { todos: [mine] });
  await screen.findAllByRole('button', { name: 'Start chat' });
  expect(screen.queryByText('Sent as written')).toBeNull();
});

it('says text goes as written on another instance chosen, even when the owner wrote it', async () => {
  const mine = item('g', { ownerWrote: true, start: { instance: glados } });

  await openTodos(`?todo=${mine.id}`, { todos: [mine], link: linkedToGlados });

  const literal = await screen.findByRole('button', { name: 'Sent as written on GLaDOS' });

  expect(literal.querySelector('.instance-name > span:last-child')?.textContent).toBe('GLaDOS');
});

it('with todo sync off, or the instance chosen unlinked, this instance can be chosen again', async () => {
  const cases: [LinkView, string][] = [
    [{ ...linkedToGlados, sync: { todos: false, calendar: false } }, 'Todo sync is off'],
    [{ ...linkedToGlados, members: [] }, "isn't linked any more"],
  ];

  for (const [link, reason] of cases) {
    const mine = item('i', { start: { instance: glados } });
    const page = await openTodos(`?todo=${mine.id}`, { todos: [mine], link });
    const bar = await waitFor(() => page.query('.form-modal'));
    const start = await within(bar).findByRole('button', { name: 'Start chat' });

    await waitFor(() => expect(start.getAttribute('aria-disabled')).toBe('true'));
    expect(within(bar).getAllByText(new RegExp(reason)).length).toBeGreaterThan(0);

    const trigger = within(bar).getByRole('button', { name: /Instance/ });
    const select = page.aria.createTester('Select', { root: trigger });

    expect(trigger.hasAttribute('disabled')).toBe(false);
    await select.open();

    const here = select.getOptions().find((option) => option.textContent === 'This instance');

    if (!here) throw new Error('This instance is missing.');

    await page.click(here);
    await waitFor(() => expect(start.getAttribute('aria-disabled')).toBeNull());
    expect(page.requests).toEqual([]);
    page.unmount();
  }
});

it("the instance chip offers members that can take it, and one that can't is disabled with why", async () => {
  const studio = 'https://studio.example.com';
  const mine = item('p', { project: '/repos/visor' });

  const page = await openTodos(`?todo=${mine.id}`, {
    todos: [mine],
    dashboard: { projects },
    link: {
      ...linkedToGlados,
      members: [...linkedToGlados.members, { url: studio, name: 'Studio' }],
    },
    repository: [
      { url: glados, name: 'GLaDOS', online: true, repository: 'has', canClone: false },
      { url: studio, name: 'Studio', online: false, repository: 'unknown', canClone: false },
    ],
  });

  const bar = await waitFor(() => page.query('.form-modal'));
  const trigger = await within(bar).findByRole('button', { name: /Instance/ });
  const select = page.aria.createTester('Select', { root: trigger });

  expect(trigger.textContent).toContain('This instance');
  await select.open();
  await waitFor(() =>
    expect(
      select.getOptions().find((option) => option.textContent?.includes('Studio'))?.textContent,
    ).toContain("Doesn't answer"),
  );

  const options = select.getOptions();
  const studioOption = options.find((option) => option.textContent?.includes('Studio'));
  const gladosOption = options.find((option) => option.textContent?.includes('GLaDOS'));

  expect(studioOption?.getAttribute('aria-disabled')).toBe('true');
  expect(gladosOption?.textContent).toContain('Has the repository');
  expect(gladosOption?.getAttribute('aria-disabled')).toBeNull();

  if (!gladosOption) throw new Error('GLaDOS is missing.');

  await page.click(gladosOption);
  await waitFor(() => expect(trigger.textContent).toContain('GLaDOS'));
  expect(within(bar).getByRole('button', { name: 'Sent as written on GLaDOS' })).toBeTruthy();
  expect(page.requests).toEqual([]);
});

it("Start is refused with why when the instance chosen can't take it", async () => {
  const mine = item('q', { project: '/repos/visor', start: { instance: glados } });

  await openTodos('', {
    todos: [mine],
    dashboard: { projects },
    link: linkedToGlados,
    repository: [
      { url: glados, name: 'GLaDOS', online: true, repository: 'missing', canClone: true },
    ],
  });

  const start = await screen.findByRole('button', { name: 'Start in visor' });

  await waitFor(() => expect(start.getAttribute('aria-disabled')).toBe('true'));
  expect(screen.getByText("GLaDOS doesn't have this todo's project repository.")).toBeTruthy();
});
