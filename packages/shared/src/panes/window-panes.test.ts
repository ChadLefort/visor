import { expect, it } from 'bun:test';

import * as z from 'zod/mini';

import { PanesParametersSchema, PanesResultSchema } from './window-panes';
import type { PanesCommand } from './window-panes';
import fixtures from './window-panes.fixtures.json';

const ID = '4f0c6f4e-2b53-4f0e-9c56-3d0a5f0f7a11';
const HOST = '9b0d7c1e-6a1f-4a55-8f0e-2f6f1f3f9c10';

const CommandEnvelopeSchema = z.strictObject({
  id: z.uuid(),
  expiresAt: z.number().check(z.int(), z.minimum(0)),
  command: PanesParametersSchema,
});

it.each(fixtures.commands)('takes the command the Mac is sent for $command.action', (command) => {
  const parsed: PanesCommand = CommandEnvelopeSchema.parse(command);

  expect(parsed as unknown).toEqual(command);
});

it.each(fixtures.layouts)(
  'takes a layout of $panes.length panes as the Mac answers it',
  (layout) => {
    const parsed: unknown = PanesResultSchema.parse({ id: ID, host: HOST, output: layout }).output;

    expect(parsed).toEqual(layout);
  },
);

it.each(fixtures.refusals)('takes the Mac saying why it left the layout alone', (refusal) => {
  const parsed: unknown = PanesResultSchema.parse({ id: ID, host: HOST, output: refusal }).output;

  expect(parsed).toEqual(refusal);
});

it.each(fixtures.links.allowed)('opens the in-app path %s', (path) => {
  expect(PanesParametersSchema.safeParse({ action: 'open', content: 'link', path }).success).toBe(
    true,
  );
});

it.each(fixtures.links.refused)('leaves the in-app path %s to the owner', (path) => {
  expect(PanesParametersSchema.safeParse({ action: 'open', content: 'link', path }).success).toBe(
    false,
  );
});

it.each([
  [{ action: 'tile' }],
  [{ action: 'open', content: 'window' }],
  [{ action: 'open', direction: 'left' }],
  [{ action: 'focus', pane: 'not-a-pane' }],
  [{ action: 'open', content: 'page', url: 'file:///etc/passwd' }],
  [{ action: 'open', content: 'link', path: '/mascot' }],
  [{ action: 'list', layout: true }],
])('refuses the arguments %j', (args) => {
  expect(PanesParametersSchema.safeParse(args).success).toBe(false);
});

it('offers every place but the terminal, which is its own kind of content', () => {
  expect(
    PanesParametersSchema.safeParse({ action: 'open', content: 'place', place: 'todos' }).success,
  ).toBe(true);
  expect(
    PanesParametersSchema.safeParse({ action: 'open', content: 'place', place: 'sites' }).success,
  ).toBe(true);
  expect(
    PanesParametersSchema.safeParse({ action: 'open', content: 'place', place: 'terminal' })
      .success,
  ).toBe(false);
});

it('takes a result only whole: the command it answers, the Mac it is from, a layout or a refusal', () => {
  const [layout] = fixtures.layouts;

  expect(PanesResultSchema.safeParse({ id: ID, host: HOST, output: layout }).success).toBe(true);
  expect(
    PanesResultSchema.safeParse({ id: ID, host: HOST, output: { error: 'No.' } }).success,
  ).toBe(true);
  expect(PanesResultSchema.safeParse({ id: ID, host: HOST, output: { ok: true } }).success).toBe(
    false,
  );
  expect(PanesResultSchema.safeParse({ id: ID, host: 'mac', output: layout }).success).toBe(false);
});
