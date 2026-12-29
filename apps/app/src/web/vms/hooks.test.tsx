/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import { useState } from 'react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { usePickedRunsIn } from './hooks';

const VM = '/repos/site';

const Places = () => {
  const [folder, setFolder] = useState<string | undefined>(VM);
  const { choices, vm, pick, request } = usePickedRunsIn({ folder, mode: 'folder' });

  return (
    <>
      <output>
        {JSON.stringify({ choices: choices.length, vm, request: request ?? 'usual' })}
      </output>
      <button type="button" onClick={() => pick(VM)}>
        Pick
      </button>
      <button type="button" onClick={() => setFolder(undefined)}>
        Clear
      </button>
    </>
  );
};

it('forgets the VM of a project once the chat is in no project', async () => {
  const { user } = await renderWebComponent(<Places />, {
    handleRequest: (request) =>
      new URL(request.url).pathname === '/api/chats/runs-in'
        ? Response.json({
            vm: null,
            choices: [
              { vm: null, label: 'This computer' },
              { vm: VM, label: 'site VM' },
            ],
          })
        : undefined,
  });

  const shown = () => JSON.parse(screen.getByRole('status').textContent ?? '') as unknown;

  await waitFor(() => expect(shown()).toMatchObject({ choices: 2 }));
  await user.click(screen.getByRole('button', { name: 'Pick' }));
  expect(shown()).toEqual({ choices: 2, vm: VM, request: VM });
  await user.click(screen.getByRole('button', { name: 'Clear' }));
  expect(shown()).toEqual({ choices: 0, vm: null, request: 'usual' });
});
