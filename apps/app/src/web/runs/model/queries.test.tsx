/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';
import type { ModelCatalog } from '@visor/shared/chats/conversation';
import type { ModelOption } from '@visor/shared/models/model-options';
import { renderComponent, testQueryClient } from '@visor/testing/render.fixture';
import { toastViews } from '@visor/ui/toasts/toast';

import { modelCatalogKey } from '~/web/data/query-keys';

import { useCatalogModel } from './catalog-model';
import { useModelCatalog, useModelFavorites } from './queries';

const glados: ModelOption = {
  provider: 'aperture',
  id: 'glados',
  name: 'GLaDOS',
  contextWindow: 100_000,
  thinkingLevels: ['off'],
};

const wheatley: ModelOption = { ...glados, id: 'wheatley', name: 'Wheatley' };

const catalog = (models: ModelOption[], favorites: string[]): ModelCatalog => ({
  models,
  workspace: { path: null, branch: null },
  preferences: { favorites },
});

const heldStars = () => {
  const bodies: unknown[] = [];
  const counts = { reads: 0 };
  let favorites: string[] = [];
  const held: ((outcome: 'ok' | 'fail') => void)[] = [];

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/tickets/PROJ-1/models' || pathname === '/api/models/available') {
      counts.reads++;

      return Response.json(
        catalog(pathname.endsWith('available') ? [glados] : [glados, wheatley], favorites),
      );
    }

    if (pathname !== '/api/tickets/PROJ-1/model-favorites') return undefined;

    bodies.push(await request.json());

    if (
      (await new Promise<'ok' | 'fail'>((settle) => {
        held.push(settle);
      })) === 'fail'
    ) {
      return Response.json({ error: 'Favorite storage unavailable.' }, { status: 503 });
    }

    favorites = ['aperture/glados'];

    return Response.json({ favorites });
  };

  const answer = async (outcome: 'ok' | 'fail') => {
    await waitFor(() => expect(held).toHaveLength(1));
    act(() => held.shift()?.(outcome));
  };

  return {
    bodies,
    handleRequest,
    answer,
    get reads() {
      return counts.reads;
    },
  };
};

const Stars = () => {
  const models = useModelCatalog('PROJ-1');
  const favorites = useModelFavorites('PROJ-1', models.data?.preferences);

  return (
    <>
      <output aria-label="Favorites">{favorites.preferences?.favorites.join(', ')}</output>
      <button type="button" onClick={() => favorites.star(glados, true)}>
        Star GLaDOS
      </button>
    </>
  );
};

const renderStars = () => {
  const backend = heldStars();
  const queryClient = testQueryClient();

  queryClient.setQueryData(modelCatalogKey('PROJ-1'), catalog([glados, wheatley], []));
  queryClient.setQueryData(modelCatalogKey('available'), catalog([glados], []));

  const view = renderComponent(<Stars />, { queryClient, handleRequest: backend.handleRequest });
  const shown = () => screen.getByRole('status', { name: 'Favorites' }).textContent;

  return { ...view, backend, queryClient, shown };
};

it('stars at once, and once saved writes the favorites into each list by its own key', async () => {
  const { user, backend, queryClient, shown } = renderStars();

  queryClient.setQueryData(modelCatalogKey('PROJ-2'), catalog([wheatley], []));
  queryClient.setQueryData(modelCatalogKey('PROJ-3'), {
    ...catalog([wheatley], []),
    hidden: [glados],
  });
  await user.click(screen.getByRole('button', { name: 'Star GLaDOS' }));

  expect(shown()).toBe('aperture/glados');
  expect(backend.bodies).toEqual([{ provider: 'aperture', modelId: 'glados', favorite: true }]);

  await backend.answer('ok');
  await waitFor(() => expect(queryClient.isMutating()).toBe(0));
  expect(shown()).toBe('aperture/glados');
  expect(queryClient.getQueryData<ModelCatalog>(modelCatalogKey('available'))).toEqual(
    catalog([glados], ['aperture/glados']),
  );
  expect(queryClient.getQueryData<ModelCatalog>(modelCatalogKey('PROJ-2'))).toEqual(
    catalog([wheatley], []),
  );
  expect(queryClient.getQueryData<ModelCatalog>(modelCatalogKey('PROJ-3'))).toEqual({
    ...catalog([wheatley], ['aperture/glados']),
    hidden: [glados],
  });
  expect(backend.reads).toBe(0);
});

it('takes a refused star back, says why, and tries again from the toast', async () => {
  const { user, backend, shown } = renderStars();

  await user.click(screen.getByRole('button', { name: 'Star GLaDOS' }));
  expect(shown()).toBe('aperture/glados');

  await backend.answer('fail');

  await waitFor(() => expect(shown()).toBe(''));

  const [toast] = Object.values(toastViews.getState());

  expect(toast).toMatchObject({
    kind: 'error',
    title: "Couldn't add GLaDOS to favorites",
    detail: 'Favorite storage unavailable.',
    action: { label: 'Try again' },
  });

  act(() => toast?.action?.onPress());
  await waitFor(() => expect(shown()).toBe('aperture/glados'));
  await backend.answer('ok');
  await waitFor(() => expect(backend.bodies).toHaveLength(2));
});

it.each([
  ['a chat', 'PROJ-1', '/api/tickets/PROJ-1/models'],
  ['no chat', undefined, '/api/models/available'],
])('reads only the list it shows for %s', async (_, ticketKey, path) => {
  const asked: string[] = [];

  const Chosen = () => {
    const { registered } = useCatalogModel({ provider: 'aperture', modelId: 'glados' }, ticketKey);

    return <output aria-label="Chosen">{registered?.name}</output>;
  };

  renderComponent(<Chosen />, {
    handleRequest: (request) => {
      asked.push(new URL(request.url).pathname);

      return Response.json(catalog([glados], []));
    },
  });

  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('GLaDOS'));
  expect(asked).toEqual([path]);
});
