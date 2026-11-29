import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';

import { profileSaved, useRemovePhoto, useRenameOwner } from './api';

afterEach(() => mock.restore());

const mount = (client: QueryClient) => {
  const state: {
    rename?: ReturnType<typeof useRenameOwner>;
    remove?: ReturnType<typeof useRemovePhoto>;
  } = {};

  const keep = (hooks: typeof state) => Object.assign(state, hooks);

  const Probe = () => {
    keep({ rename: useRenameOwner(), remove: useRemovePhoto() });

    return null;
  };

  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Probe />
    </QueryClientProvider>,
  );

  return state;
};

const owner = { owner: { id: 'fixture-owner', username: 'fixture.owner', name: 'Fixture Owner' } };

it('with nothing saving, the profile counts as saved at once', async () => {
  expect(await profileSaved(new QueryClient())).toBe(true);
});

it('waits for a pending name save and says whether it went through', async () => {
  const client = new QueryClient();
  const { rename } = mount(client);
  let answer = (_response: Response) => {};

  spyOn(globalThis, 'fetch').mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      answer = resolve;
    }),
  );

  rename?.mutate('Fixture Owner');

  let settled = false;

  const saved = profileSaved(client).then((value) => {
    settled = true;

    return value;
  });

  await Promise.resolve();
  expect(settled).toBe(false);

  answer(Response.json(owner));
  expect(await saved).toBe(true);
});

it('a failed photo removal keeps the profile unsaved', async () => {
  const client = new QueryClient();
  const { remove } = mount(client);

  spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('nope', { status: 500 }));
  remove?.mutate();

  expect(await profileSaved(client)).toBe(false);
});
