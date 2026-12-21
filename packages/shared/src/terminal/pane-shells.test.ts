import { expect, it } from 'bun:test';

import * as z from 'zod/mini';

import fixtures from './pane-shells.fixtures.json';
import { PANE_TERMINAL, StartPaneShellSchema } from './terminals';
import type { PaneShell } from './terminals';

const HOST = '9b0d7c1e-6a1f-4a55-8f0e-2f6f1f3f9c10';

const PaneShellSchema = z.object({
  id: z.string().check(z.regex(PANE_TERMINAL)),
  folder: z.string(),
  program: z.string(),
  busy: z.boolean(),
  attached: z.boolean(),
});

it.each(fixtures.places)('takes the place the Mac names a pane shell at: $kind', (place) => {
  const parsed: unknown = StartPaneShellSchema.parse({ place, host: HOST });

  expect(parsed).toEqual({ place, host: HOST });
});

it('refuses a pane shell from a Mac that gives no id of its own', () => {
  expect(
    StartPaneShellSchema.safeParse({ place: { kind: 'home' }, host: 'this Mac' }).success,
  ).toBe(false);
});

it.each(fixtures.shells)('describes the pane shell $id as the Mac reads it', (shell) => {
  const parsed: PaneShell = PaneShellSchema.parse(shell);

  expect(parsed).toEqual(shell);
});
