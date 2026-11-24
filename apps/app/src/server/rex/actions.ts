import { getLogger } from '@logtape/logtape';
import type { RexAction, RexActionName, RexActionResult } from '@visor/shared/rex';
import * as z from 'zod/mini';

import type { AgentLaunch } from '@/server/terminals/agents';

import { AnySchema, callTerminal, type RexControl, RexError, rexFailure } from './control';
import { TERMINAL } from './protocol';
import { balanced, focusedOf, placeOf, ViewSchema, windowOf } from './view';

const logger = getLogger(['visor', 'rex']);

const ProcessSchema = z.object({
  foreground: z.optional(z.nullable(z.object({ cwd: z.optional(z.string()) }))),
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
    z.array(z.object({ action: z.string(), args: z.optional(z.unknown()) })),
  ),
});

/** The connection an action runs on, attached to the session it acts on. */
type Context = { control: RexControl; session: string };

/** One of Rex's own keymap actions, and the arguments that tell it apart from its siblings. */
export type KeyMatch = { action: string; args?: object };

const view = ({ control, session }: Context) =>
  control.call('session.view', { session_id: session }, ViewSchema);

const shell = (cwd?: string) => ({
  block: { flavor: TERMINAL.shell, ...(cwd ? { options: { cwd } } : {}) },
});

// A new pane or tab starts where the pane it came from is working, as it does on the Mac.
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
      "A Rex pane's folder couldn't be read, so the new one opens in Rex's default: {code}",
      { code: rexFailure(error).code },
    );

    return undefined;
  });

  return shell(process?.foreground?.cwd);
};

/** Types into a terminal as if on its keyboard. */
export const typeInto = ({ control, session }: Context, block: string, data: string) =>
  callTerminal(control, TERMINAL.write, { session, block }, { data }, AnySchema);

const focus = (session: string, block: string | null | undefined): RexActionResult => ({
  focus: block ? { session, block } : null,
});

const focusedNow = async (context: Context) =>
  focus(context.session, focusedOf(await view(context)));

/** The new pane Rex named, or the one it focused when its answer left the new one out. */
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

// A new tab with a shell that starts the agent, so the shell is still there when the agent ends.
const newAgentTab = async (context: Context, block: string | undefined, launch: AgentLaunch) => {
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

  for (const step of window ? balanced(window) : [])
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

  return focus(context.session, block);
};

// Rex moves through panes and tabs from its own focus, so the phone's pane takes it first.
const cycle = async (context: Context, method: string, block?: string) => {
  if (block) await onBlock(context, 'session.focus_block', block);

  await context.control.call(method, { session_id: context.session, wrap: true }, AnySchema);

  return focusedNow(context);
};

const goToTab = async (context: Context, index: number) => {
  const window = (await view(context)).windows?.[index - 1];

  if (window?.window_id)
    await context.control.call(
      'session.focus_window',
      { session_id: context.session, window_id: window.window_id },
      AnySchema,
    );

  return focusedNow(context);
};

// The owner's own config actions, which run on the Rex server for whichever client asks.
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

  // A new session asks its client to show it, which here means the phone goes there.
  const selected = (client_actions ?? []).find((queued) => queued.action === 'session.select');
  const target = (selected?.args as { session_id?: unknown } | undefined)?.session_id;

  if (typeof target !== 'string') return focusedNow(context);

  await context.control.attach(target);

  return focusedNow({ ...context, session: target });
};

/** How a drop on a side of a pane divides it, as `session.move_block` takes it. */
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

/** Runs an undo after a failed step, which can only say it failed too: the step's error is the one told. */
const undo = async (what: string, step: () => Promise<unknown>) => {
  await step().catch((error: unknown) => {
    logger.warn('A Rex pane move failed, and so did undoing it ({what}): {code}', {
      what,
      code: rexFailure(error).code,
    });
  });
};

/**
 * A pane in a split becomes a tab of its own. Rex has no server call for it (Rex.app's own action
 * isn't on a headless server), so a stand-in shell holds a new tab while the pane moves in beside
 * it, then closes. A failed step undoes the ones before it.
 */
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

type ActionOf<N extends RexActionName> = Extract<RexAction, { action: N }>;

type Entry<N extends RexActionName> = {
  /** The owner's keymap binding that does the same on the Mac, whose keys the phone shows. */
  keys?: KeyMatch;
  run: (context: Context, action: ActionOf<N>, launch?: AgentLaunch) => Promise<RexActionResult>;
};

/** Every phone action: the Rex key it stands for, and the calls that do it. */
export const REX_ACTIONS: { [N in RexActionName]: Entry<N> } = {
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
  // A popup's keys are the owner's per name, so they're read from the keymap by name instead.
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
  'move-pane': {
    run: async (context, { block, target, side }) => {
      await moveBeside(context, block, target, SIDES[side]);

      return focus(context.session, block);
    },
  },
  'break-out': { run: (context, { block }) => breakOut(context, block) },
  'new-agent': {
    run: (context, { block }, launch) =>
      launch ? newAgentTab(context, block, launch) : Promise.resolve(focus(context.session, block)),
  },
};

const run = <N extends RexActionName>(
  context: Context,
  action: ActionOf<N>,
  launch?: AgentLaunch,
) => (REX_ACTIONS[action.action] as Entry<N>).run(context, action, launch);

/**
 * A new session with one window holding a shell, which starts the agent when there's one. Rex
 * doesn't attach the connection that creates a session, and a view needs it attached.
 */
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

/** Does what one of the owner's Rex keys does, on the phone's pane, and says which pane to show. */
export const runAction = (
  control: RexControl,
  session: string,
  action: RexAction,
  launch?: AgentLaunch,
) => run({ control, session }, action, launch);
