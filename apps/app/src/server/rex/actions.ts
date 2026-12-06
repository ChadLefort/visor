import { getLogger } from '@logtape/logtape';
import type { RexAction, RexActionName, RexActionResult } from '@visor/shared/rex/rex';
import * as z from 'zod/mini';

import type { AgentLaunch } from '~/server/terminals/agents';

import { AnySchema, callTerminal, RexError, rexFailure } from './control';
import type { RexControl } from './control';
import { TERMINAL } from './protocol';
import { balanced, focusedOf, placeOf, ViewSchema, windowOf } from './view';

const logger = getLogger(['visor', 'rex']);

export const ProcessSchema = z.object({
  foreground: z.optional(
    z.nullable(
      z.object({
        cwd: z.optional(z.string()),
        script: z.optional(z.string()),
        argv0: z.optional(z.string()),
        name: z.optional(z.string()),
        pid: z.optional(z.int()),
      }),
    ),
  ),
  home: z.optional(z.nullable(z.string())),
});

// Rex lists the new blocks, but an answer without them still made them, so it isn't a failure.
const blockIds = z.optional(z.nullable(z.array(z.nullable(z.string()))));

const CreatedSchema = z.object({ block_ids: blockIds });

const WindowCreatedSchema = z.object({
  window_id: z.optional(z.nullable(z.string())),
  block_ids: blockIds,
});

const SessionCreatedSchema = z.object({
  session_id: z.string(),
  initial_windows: z.optional(z.nullable(z.array(z.object({ block_ids: blockIds })))),
});

const PerformedSchema = z.object({
  client_actions: z.nullable(
    z.array(
      z.object({
        action: z.string(),
        args: z.catch(z.optional(z.object({ session_id: z.optional(z.string()) })), undefined),
      }),
    ),
  ),
});

type Context = { control: RexControl; session: string };

export type KeyMatch = { action: string; args?: object };

const view = ({ control, session }: Context) =>
  control.call('session.view', { session_id: session }, ViewSchema);

const shell = (cwd?: string) => ({
  block: { flavor: TERMINAL.shell, ...(cwd ? { options: { cwd } } : {}) },
});

const shellBeside = async ({ control, session }: Context, block: string | undefined) => {
  if (!block) return shell();

  const process = await callTerminal(
    control,
    TERMINAL.process,
    { session, block },
    {},
    ProcessSchema,
  ).catch((error: unknown) => {
    logger.warn(
      "A Rex pane's directory couldn't be read, so the new one opens in Rex's default: {code}",
      { code: rexFailure(error).code },
    );

    return undefined;
  });

  return shell(process?.foreground?.cwd);
};

export const typeInto = ({ control, session }: Context, block: string, data: string) =>
  callTerminal(control, TERMINAL.write, { session, block }, { data }, AnySchema);

const focus = (session: string, block: string | null | undefined): RexActionResult => ({
  focus: block ? { session, block } : null,
});

const focusedNow = async (context: Context) =>
  focus(context.session, focusedOf(await view(context)));

const created = (context: Context, block: string | null | undefined) =>
  block ? focus(context.session, block) : focusedNow(context);

const newWindow = async (context: Context, layout: object) => {
  const { block_ids } = await context.control.call(
    'session.new_window',
    { session_id: context.session, layout, focus: true },
    CreatedSchema,
  );

  return block_ids?.[0];
};

// Start the agent inside a shell so the shell remains after the agent exits.
export const newAgent = async (
  control: RexControl,
  session: string,
  block: string | undefined,
  launch: AgentLaunch,
) => {
  const context = { control, session };

  const opened = await newWindow(
    context,
    launch.folder ? shell(launch.folder) : await shellBeside(context, block),
  );

  if (opened) await typeInto(context, opened, launch.line);

  return created(context, opened);
};

const split = async (context: Context, block: string | undefined, direction: string) => {
  const { block_ids } = await context.control.call(
    'session.new_split',
    {
      session_id: context.session,
      ...(block ? { anchor_id: block } : {}),
      direction,
      side: 'after',
      layout: await shellBeside(context, block),
      focus: true,
    },
    CreatedSchema,
  );

  return created(context, block_ids?.[0]);
};

const onBlock = async (context: Context, method: string, block: string | undefined) => {
  await context.control.call(
    method,
    { session_id: context.session, ...(block ? { block_id: block } : {}) },
    AnySchema,
  );
};

const balance = async (context: Context, block: string | undefined) => {
  const window = block ? windowOf(await view(context), block) : undefined;

  for (const step of window ? balanced(window) : []) {
    await context.control.call(
      'session.resize_pane',
      {
        session_id: context.session,
        direction: step.direction,
        before_block_id: step.before,
        after_block_id: step.after,
        ratio: step.ratio,
      },
      AnySchema,
    );
  }

  return focus(context.session, block);
};

// Rex cycles relative to its own focus, so focus the phone's pane first.
const cycle = async (context: Context, method: string, block?: string) => {
  if (block) await onBlock(context, 'session.focus_block', block);

  await context.control.call(method, { session_id: context.session, wrap: true }, AnySchema);

  return focusedNow(context);
};

const goToTab = async (context: Context, index: number) => {
  const window = (await view(context)).windows?.[index - 1];

  if (window?.window_id) {
    await context.control.call(
      'session.focus_window',
      { session_id: context.session, window_id: window.window_id },
      AnySchema,
    );
  }

  return focusedNow(context);
};

const configAction = async (
  context: Context,
  block: string | undefined,
  action: string,
  args?: object,
) => {
  const { client_actions } = await context.control.call(
    'client.action',
    {
      action,
      session_id: context.session,
      ...(block ? { block_id: block } : {}),
      ...(args ? { args } : {}),
    },
    PerformedSchema,
  );

  const selected = (client_actions ?? []).find((queued) => queued.action === 'session.select');
  const target = selected?.args?.session_id;

  if (target === undefined) return focusedNow(context);

  await context.control.attach(target);

  return focusedNow({ ...context, session: target });
};

const SIDES = {
  left: { direction: 'horizontal', side: 'before' },
  right: { direction: 'horizontal', side: 'after' },
  top: { direction: 'vertical', side: 'before' },
  bottom: { direction: 'vertical', side: 'after' },
} as const;

type Beside = { direction?: string; side?: 'before' | 'after'; ratio?: number };

const moveBeside = (context: Context, block: string, anchor: string, beside: Beside = {}) =>
  context.control.call(
    'session.move_block',
    { session_id: context.session, block_id: block, anchor_block_id: anchor, ...beside },
    AnySchema,
  );

const undo = async (what: string, step: () => Promise<unknown>) => {
  await step().catch((error: unknown) => {
    logger.warn('A Rex pane move failed, and so did undoing it ({what}): {code}', {
      what,
      code: rexFailure(error).code,
    });
  });
};

// Headless Rex has no break-out RPC, so open a temporary tab with a stand-in shell, move the pane beside it, then close the stand-in.
const breakOut = async (context: Context, block: string) => {
  const from = windowOf(await view(context), block);
  const place = from ? placeOf(from, block) : undefined;

  if (!place) return focus(context.session, block);

  const { window_id, block_ids } = await context.control.call(
    'session.new_window',
    { session_id: context.session, layout: shell(), focus: false },
    WindowCreatedSchema,
  );

  const standIn = block_ids?.[0];

  const closeTab = () =>
    context.control.call(
      'session.close_window',
      { session_id: context.session, window_id },
      AnySchema,
    );

  try {
    if (!standIn) throw new RexError('unexpected', "Rex didn't name the new tab's shell.");

    await moveBeside(context, block, standIn);
  } catch (error) {
    if (window_id) await undo('closing the new tab', closeTab);

    throw error;
  }

  try {
    await onBlock(context, 'block.close', standIn);
  } catch (error) {
    await undo('moving the pane back', () =>
      moveBeside(context, block, place.anchor, {
        direction: place.direction,
        side: place.side,
        ratio: place.ratio,
      }),
    );

    if (window_id) await undo('closing the new tab', closeTab);

    throw error;
  }

  return focus(context.session, block);
};

export type StandardRexAction = Exclude<RexAction, { action: 'new-agent' }>;

type StandardRexActionName = Exclude<RexActionName, 'new-agent'>;

type ActionOf<N extends StandardRexActionName> = Extract<StandardRexAction, { action: N }>;

type Entry<N extends StandardRexActionName> = {
  keys?: KeyMatch;
  run: (context: Context, action: ActionOf<N>) => Promise<RexActionResult>;
};

export const REX_ACTIONS: { [N in StandardRexActionName]: Entry<N> } = {
  'split-right': {
    keys: { action: 'pane.split', args: { direction: 'right' } },
    run: (context, { block }) => split(context, block, 'horizontal'),
  },
  'split-down': {
    keys: { action: 'pane.split', args: { direction: 'down' } },
    run: (context, { block }) => split(context, block, 'vertical'),
  },
  close: {
    keys: { action: 'pane.close' },
    run: async (context, { block }) => {
      await onBlock(context, 'block.close', block);

      return focusedNow(context);
    },
  },
  zoom: {
    keys: { action: 'pane.zoom' },
    run: async (context, { block }) => {
      await onBlock(context, 'session.zoom_block', block);

      return focus(context.session, block);
    },
  },
  balance: {
    keys: { action: 'pane.balance' },
    run: (context, { block }) => balance(context, block),
  },
  'next-pane': {
    keys: { action: 'pane.focus_next' },
    run: (context, { block }) => cycle(context, 'session.focus_next_pane', block),
  },
  'previous-pane': {
    keys: { action: 'pane.focus_previous' },
    run: (context, { block }) => cycle(context, 'session.focus_previous_pane', block),
  },
  'new-tab': {
    keys: { action: 'client.tab.new' },
    run: async (context, { block }) =>
      created(context, await newWindow(context, await shellBeside(context, block))),
  },
  'next-tab': {
    keys: { action: 'client.tab.next' },
    run: (context) => cycle(context, 'session.focus_next_window'),
  },
  'previous-tab': {
    keys: { action: 'client.tab.previous' },
    run: (context) => cycle(context, 'session.focus_previous_window'),
  },
  'go-to-tab': {
    keys: { action: 'client.tab.goto', args: { index: 1 } },
    run: (context, { index }) => goToTab(context, index),
  },
  'new-session': {
    keys: { action: 'session_new_numbered' },
    run: (context, { block }) => configAction(context, block, 'session_new_numbered'),
  },
  // Popup keys are per-name in Rex's keymap, so keys.ts reads them by popup name instead.
  popup: { run: (context, { block, name }) => configAction(context, block, 'popup', { name }) },
  'close-session': {
    run: async ({ control, session }) => {
      await control.call('session.destroy', { session_id: session }, AnySchema);

      return focus(session, null);
    },
  },
  'rename-session': {
    run: async (context, { label }) => {
      await context.control.call(
        'session.set_label',
        { session_id: context.session, label },
        AnySchema,
      );

      return focusedNow(context);
    },
  },
  'close-window': {
    run: async (context, { window }) => {
      await context.control.call(
        'session.close_window',
        { session_id: context.session, window_id: window },
        AnySchema,
      );

      return focusedNow(context);
    },
  },
  'rename-window': {
    run: async (context, { window, label }) => {
      await context.control.call(
        'session.set_window_label',
        { session_id: context.session, window_id: window, label },
        AnySchema,
      );

      return focusedNow(context);
    },
  },
  'rename-block': {
    run: async (context, { block, label }) => {
      await context.control.call(
        'session.set_block_label',
        { session_id: context.session, block_id: block, label },
        AnySchema,
      );

      return focusedNow(context);
    },
  },
  'move-pane': {
    run: async (context, { block, target, side }) => {
      await moveBeside(context, block, target, SIDES[side]);

      return focus(context.session, block);
    },
  },
  'break-out': { run: (context, { block }) => breakOut(context, block) },
  'move-session': {
    run: async (context, { before }) => {
      await context.control.call(
        'session.move',
        { session_id: context.session, ...(before ? { before_session_id: before } : {}) },
        AnySchema,
      );

      return focusedNow(context);
    },
  },
  'move-window': {
    run: async (context, { window, before }) => {
      await context.control.call(
        'session.move_window',
        {
          session_id: context.session,
          window_id: window,
          ...(before ? { before_window_id: before } : {}),
        },
        AnySchema,
      );

      return focusedNow(context);
    },
  },
};

const run = <N extends StandardRexActionName>(context: Context, action: ActionOf<N>) =>
  (REX_ACTIONS[action.action] as Entry<N>).run(context, action);

// Rex doesn't attach the creating connection automatically, and session.view requires attachment.
export const createSession = async (control: RexControl, launch?: AgentLaunch) => {
  const { session_id, initial_windows } = await control.call(
    'session.create',
    { initial_windows: [{ layout: shell(launch?.folder) }] },
    SessionCreatedSchema,
  );

  const context = { control, session: session_id };

  await control.attach(session_id);

  const shown = await created(context, initial_windows?.[0]?.block_ids?.[0]);

  if (launch && shown.focus) await typeInto(context, shown.focus.block, launch.line);

  return shown;
};

export const runAction = (control: RexControl, session: string, action: StandardRexAction) =>
  run({ control, session }, action);
