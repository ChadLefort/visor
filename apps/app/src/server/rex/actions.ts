import { getLogger } from '@logtape/logtape';
import type { RexAction, RexActionResult } from '@visor/shared/rex';
import * as z from 'zod/mini';

import { AnySchema, type RexControl, rexFailure } from './control';
import { balanced, focusedOf, ViewSchema, windowOf } from './view';

const logger = getLogger(['visor', 'rex']);

const SHELL = 'com.superlogical.terminal.shell';

const ProcessSchema = z.object({
  foreground: z.optional(z.nullable(z.object({ cwd: z.optional(z.string()) }))),
});

const CreatedSchema = z.object({ block_ids: z.nullable(z.array(z.nullable(z.string()))) });

const PerformedSchema = z.object({
  client_actions: z.nullable(
    z.array(z.object({ action: z.string(), args: z.optional(z.unknown()) })),
  ),
});

const view = (control: RexControl, session: string) =>
  control.call('session.view', { session_id: session }, ViewSchema);

// A new pane or tab starts where the pane it came from is working, as it does on the Mac.
const shellBeside = async (control: RexControl, session: string, block: string | undefined) => {
  if (!block) return { block: { flavor: SHELL } };

  const process = await control
    .call(
      `com.superlogical.terminal.process`,
      { session_id: session, block_id: block, args: {} },
      ProcessSchema,
    )
    .catch((error: unknown) => {
      logger.warn(
        "A Rex pane's folder couldn't be read, so the new one opens in Rex's default: {code}",
        {
          code: rexFailure(error).code,
        },
      );

      return undefined;
    });

  const cwd = process?.foreground?.cwd;

  return { block: { flavor: SHELL, ...(cwd ? { options: { cwd } } : {}) } };
};

/** An agent for a new tab to run, and where it starts; without a folder, where the pane works. */
export type Launch = { command: string; folder?: string };

// A new tab with a shell that starts the agent, so the shell is still there when the agent ends.
const newAgentTab = async (
  control: RexControl,
  session: string,
  block: string | undefined,
  launch: Launch,
) => {
  const layout = launch.folder
    ? { block: { flavor: SHELL, options: { cwd: launch.folder } } }
    : await shellBeside(control, session, block);

  const { block_ids } = await control.call(
    'session.new_window',
    { session_id: session, layout, focus: true },
    CreatedSchema,
  );

  const created = block_ids?.[0];

  if (created)
    await control.call(
      'com.superlogical.terminal.write',
      { session_id: session, block_id: created, args: { data: `${launch.command}\r` } },
      AnySchema,
    );

  return focus(session, created);
};

const focus = (session: string, block: string | null | undefined): RexActionResult => ({
  focus: block ? { session, block } : null,
});

const focusedNow = async (control: RexControl, session: string) =>
  focus(session, focusedOf(await view(control, session)));

const split = async (
  control: RexControl,
  session: string,
  block: string | undefined,
  direction: string,
) => {
  const { block_ids } = await control.call(
    'session.new_split',
    {
      session_id: session,
      ...(block ? { anchor_id: block } : {}),
      direction,
      side: 'after',
      layout: await shellBeside(control, session, block),
      focus: true,
    },
    CreatedSchema,
  );

  return focus(session, block_ids?.[0]);
};

const balance = async (control: RexControl, session: string, block: string | undefined) => {
  const current = await view(control, session);
  const window = block ? windowOf(current, block) : undefined;

  for (const step of window ? balanced(window) : [])
    await control.call(
      'session.resize_pane',
      {
        session_id: session,
        direction: step.direction,
        before_block_id: step.before,
        after_block_id: step.after,
        ratio: step.ratio,
      },
      AnySchema,
    );

  return focus(session, block);
};

// Rex moves through panes from its own focus, so the phone's pane takes it first.
const cyclePane = async (
  control: RexControl,
  session: string,
  block: string | undefined,
  next: boolean,
) => {
  if (block)
    await control.call('session.focus_block', { session_id: session, block_id: block }, AnySchema);

  await control.call(
    next ? 'session.focus_next_pane' : 'session.focus_previous_pane',
    { session_id: session, wrap: true },
    AnySchema,
  );

  return focusedNow(control, session);
};

const goToTab = async (control: RexControl, session: string, index: number) => {
  const window = (await view(control, session)).windows?.[index - 1];

  if (window?.window_id)
    await control.call(
      'session.focus_window',
      { session_id: session, window_id: window.window_id },
      AnySchema,
    );

  return focusedNow(control, session);
};

// The owner's own config actions, which run on the Rex server for whichever client asks.
const configAction = async (
  control: RexControl,
  session: string,
  block: string | undefined,
  action: string,
  args?: object,
) => {
  const { client_actions } = await control.call(
    'client.action',
    {
      action,
      session_id: session,
      ...(block ? { block_id: block } : {}),
      ...(args ? { args } : {}),
    },
    PerformedSchema,
  );

  // A new session asks its client to show it, which here means the phone goes there.
  const selected = (client_actions ?? []).find((queued) => queued.action === 'session.select');
  const target = (selected?.args as { session_id?: unknown } | undefined)?.session_id;

  if (typeof target !== 'string') return focusedNow(control, session);

  await control.call('session.attach', { session_id: target }, AnySchema);

  return focusedNow(control, target);
};

const newTab = async (control: RexControl, session: string, block: string | undefined) => {
  const { block_ids } = await control.call(
    'session.new_window',
    { session_id: session, layout: await shellBeside(control, session, block), focus: true },
    CreatedSchema,
  );

  return focus(session, block_ids?.[0]);
};

type TabAction = Extract<RexAction, { action: 'next-tab' | 'previous-tab' | 'go-to-tab' }>;

const tabs = async (control: RexControl, session: string, action: TabAction) => {
  if (action.action === 'go-to-tab') return goToTab(control, session, action.index);

  await control.call(
    action.action === 'next-tab' ? 'session.focus_next_window' : 'session.focus_previous_window',
    { session_id: session, wrap: true },
    AnySchema,
  );

  return focusedNow(control, session);
};

const onPane = async (
  control: RexControl,
  session: string,
  action: Exclude<RexAction, TabAction>,
  launch?: Launch,
) => {
  const block = action.block;

  switch (action.action) {
    case 'split-right':
      return split(control, session, block, 'horizontal');
    case 'split-down':
      return split(control, session, block, 'vertical');
    case 'close':
      await control.call(
        'block.close',
        { session_id: session, ...(block ? { block_id: block } : {}) },
        AnySchema,
      );

      return focusedNow(control, session);
    case 'zoom':
      await control.call(
        'session.zoom_block',
        { session_id: session, ...(block ? { block_id: block } : {}) },
        AnySchema,
      );

      return focus(session, block);
    case 'balance':
      return balance(control, session, block);
    case 'next-pane':
    case 'previous-pane':
      return cyclePane(control, session, block, action.action === 'next-pane');
    case 'new-tab':
      return newTab(control, session, block);
    case 'new-session':
      return configAction(control, session, block, 'session_new_numbered');
    case 'popup':
      return configAction(control, session, block, 'popup', { name: action.name });
    case 'new-agent':
      return launch ? newAgentTab(control, session, block, launch) : focus(session, block);
  }
};

/** Does what one of the owner's Rex keys does, on the phone's pane, and says which pane to show. */
export const runAction = async (
  control: RexControl,
  session: string,
  action: RexAction,
  launch?: Launch,
) => {
  await control.call('session.attach', { session_id: session }, AnySchema);

  switch (action.action) {
    case 'next-tab':
    case 'previous-tab':
    case 'go-to-tab':
      return tabs(control, session, action);
    default:
      return onPane(control, session, action, launch);
  }
};
