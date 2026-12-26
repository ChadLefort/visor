/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';

import { useSignOut } from '~/web/auth/useSignOut';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { useComposerDraft } from './useComposerDraft';

const Box = ({ ticketKey }: { ticketKey: string }) => {
  const draft = useComposerDraft({ ...generalTicket, key: ticketKey });
  const logout = useSignOut();

  return (
    <>
      <input
        aria-label="Message"
        value={draft.content}
        onChange={(event) => draft.changeContent(event.target.value)}
      />
      <output>{draft.shellMode ?? 'message'}</output>
      <button type="button" onClick={() => draft.setShellMode('shared')}>
        Bash
      </button>
      <button type="button" onClick={() => draft.deliver(draft.content)}>
        Send
      </button>
      <button type="button" onClick={() => logout.mutate()}>
        Sign out
      </button>
    </>
  );
};

const open = async (ticketKey: string) => {
  const answers: ((response: Response) => void)[] = [];

  const view = await renderWebComponent(<Box ticketKey={ticketKey} />, {
    handleRequest: (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/auth/sign-out') return Response.json({ ok: true });

      if (pathname === '/api/session') {
        return Response.json({
          authenticated: true,
          requiresAuth: true,
          owner: { id: 'owner', username: 'owner', name: 'Owner' },
        });
      }

      if (request.method !== 'POST') return Response.json({}, { status: 404 });

      return new Promise<Response>((resolve) => {
        answers.push(resolve);
      });
    },
  });

  return {
    ...view,
    box: screen.getByRole<HTMLInputElement>('textbox', { name: 'Message' }),
    press: (name: string) => view.user.click(screen.getByRole('button', { name })),
    answers,
  };
};

test('a half-typed reply waits for its conversation to open again, bash mode and all', async () => {
  const first = await open('TEST-428');

  await first.press('Bash');
  await first.user.type(first.box, 'git status');
  first.unmount();

  const other = await open('TEST-431');

  expect(other.box.value).toBe('');
  other.unmount();

  const again = await open('TEST-428');

  expect(again.box.value).toBe('git status');
  expect(screen.getByRole('status').textContent).toBe('shared');
  await again.user.clear(again.box);
});

test('a reply that failed after its conversation closed is back in the box', async () => {
  const first = await open('TEST-440');

  await first.user.type(first.box, 'Force push now');
  await waitFor(async () => {
    await first.press('Send');
    expect(first.answers).toHaveLength(1);
  });
  first.unmount();
  first.answers[0]?.(Response.json({ error: 'Visor is restarting.' }, { status: 503 }));

  const again = await open('TEST-440');

  await waitFor(() => expect(again.box.value).toBe('Force push now'));
});

test('signing out leaves nothing half-typed behind', async () => {
  const first = await open('TEST-428');

  await first.user.type(first.box, 'Something private');
  await first.press('Sign out');
  await waitFor(() => expect(first.box.value).toBe(''));
  first.unmount();

  expect((await open('TEST-428')).box.value).toBe('');
});
