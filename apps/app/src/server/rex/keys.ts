import type { RexActionName } from '@visor/shared/rex';
import * as z from 'zod/mini';

const PREFIX = 'ctrl+b';

/** The owner's bindings, as `client.keymap` reads them from their config. */
export const KeymapSchema = z.object({
  bindings: z.nullable(
    z.array(
      z.object({
        keys: z.array(z.string()),
        action: z.string(),
        args: z.optional(z.unknown()),
        source: z.optional(z.string()),
        mode: z.optional(z.string()),
      }),
    ),
  ),
});

type Binding = NonNullable<z.infer<typeof KeymapSchema>['bindings']>[number];

// Which of Rex's own actions each phone action stands for, and the arguments that tell them apart.
const MATCHES: Record<
  Exclude<RexActionName, 'popup' | 'new-agent'>,
  { action: string; args?: object }
> = {
  'split-right': { action: 'pane.split', args: { direction: 'right' } },
  'split-down': { action: 'pane.split', args: { direction: 'down' } },
  close: { action: 'pane.close' },
  zoom: { action: 'pane.zoom' },
  balance: { action: 'pane.balance' },
  'next-pane': { action: 'pane.focus_next' },
  'previous-pane': { action: 'pane.focus_previous' },
  'new-tab': { action: 'client.tab.new' },
  'next-tab': { action: 'client.tab.next' },
  'previous-tab': { action: 'client.tab.previous' },
  'go-to-tab': { action: 'client.tab.goto', args: { index: 1 } },
  'new-session': { action: 'session_new_numbered' },
};

const matches = (binding: Binding, { action, args }: { action: string; args?: object }) =>
  binding.action === action &&
  Object.entries(args ?? {}).every(
    ([key, value]) => (binding.args as Record<string, unknown> | undefined)?.[key] === value,
  );

const line = (binding: Binding) => Number(binding.source?.split(':').at(-1) ?? 0);

/**
 * The binding to show for an action: one behind the Ctrl+B prefix when there is one, as a phone
 * shows them, and of those the config's last, where the familiar ones usually sit, like % after |.
 */
const shown = (bindings: Binding[]) => {
  const last = (binding: Binding) => binding.keys.at(-1) ?? '';
  const plain = new Set(bindings.map(last));

  // Shift with a letter is the same key held differently; the plain letter reads better when bound.
  const prefixed = bindings.filter((binding) => {
    const shifted = /^shift\+([a-z])$/.exec(last(binding));

    return binding.keys[0] === PREFIX && !(shifted && plain.has(shifted[1] ?? ''));
  });

  const pool = prefixed.length ? prefixed : bindings;

  return pool.toSorted((a, b) => line(b) - line(a))[0]?.keys;
};

/** The owner's keys for each phone action, and their popups with theirs, from the keymap. */
export const ownerKeys = (keymap: z.infer<typeof KeymapSchema>) => {
  const bindings = (keymap.bindings ?? []).filter((binding) => !binding.mode);
  const keys: Record<string, string[]> = {};

  for (const [name, match] of Object.entries(MATCHES)) {
    const found = shown(bindings.filter((binding) => matches(binding, match)));

    if (found) keys[name] = found;
  }

  const popups = [
    ...new Set(
      bindings
        .toSorted((a, b) => line(a) - line(b))
        .flatMap((binding) => {
          const name = (binding.args as { name?: unknown } | undefined)?.name;

          return binding.action === 'popup' && typeof name === 'string' ? [name] : [];
        }),
    ),
  ];

  for (const name of popups) {
    const found = shown(
      bindings.filter((binding) => matches(binding, { action: 'popup', args: { name } })),
    );

    if (found) keys[`popup:${name}`] = found;
  }

  return { keys, popups };
};
