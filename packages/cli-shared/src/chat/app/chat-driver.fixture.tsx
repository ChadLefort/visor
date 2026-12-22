import { rm } from 'node:fs/promises';

import type { RGBA } from '@opentui/core';
import { MouseButtons } from '@opentui/core/testing';
import type { MouseButton } from '@opentui/core/testing';
import { testRender } from '@opentui/react/test-utils';
import { AppShell } from '@visor/cli-shared/app/AppShell';
import { sharedViews } from '@visor/cli-shared/app/views';
import { sharedStatePath } from '@visor/cli-shared/cli/state';
import { AI_USAGE_DEFAULTS } from '@visor/cli-shared/features/ai-usage/config';
import { managedClient } from '@visor/cli-shared/managed/client';
import { queryClient } from '@visor/cli-shared/query-client';
import { API_PATHS } from '@visor/shared/api/api-paths';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { ticketPath } from '@visor/shared/chats/ticket-path';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { Needs } from '@visor/shared/needs-you/needs-you-rows';
import { PUSH_NOTICES_PATH } from '@visor/shared/notifications/push';
import { act } from 'react';

import type { Ring } from '../alerts/ring';
import { fixtureBackend } from '../backend/backend.fixture';
import { chatTicket, dashboardFixture } from '../backend/conversation.fixture';

const offline = managedClient({
  select: async () => ({ name: 'fixture', services: [], launches: () => [] }),
  run: async () => ({ ok: false, error: 'This fixture runs no managed commands.' }),
  docker: {
    ready: async () => false,
    workspaces: async () => [],
    run: async () => {
      throw new Error('This fixture runs no Docker.');
    },
  },
});

const DRAWS = 1000;

const hexOf = (color: RGBA) =>
  `#${color
    .toInts()
    .slice(0, 3)
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;

export const openChat = async (
  snapshot: ConversationSnapshot,
  answers?: Record<string, unknown>,
  dashboard = dashboardFixture(),
) => {
  const backend = fixtureBackend(answers);
  const path = ticketPath(chatTicket.key);
  const rung: Parameters<Ring>[0][] = [];

  const show = (next: ConversationSnapshot) =>
    backend.show(`${ticketPath(next.ticket.key)}/events`, next);

  backend.show('/api/events', dashboard);
  show(snapshot);

  let setup!: Awaited<ReturnType<typeof testRender>>;

  await act(async () => {
    setup = await testRender(
      <AppShell
        definition={{ sections: [], views: sharedViews, worktree: { label: 'Worktree' } }}
        config={{ environments: [], process_matchers: [], ai_usage: AI_USAGE_DEFAULTS }}
        chats={backend.chats}
        ring={(alert) => rung.push(alert)}
        managed={offline}
        appearance={{
          read: async () => undefined,
          choose: async () => {
            throw new Error('This fixture saves no theme.');
          },
        }}
        initialView={{ name: 'chat', key: chatTicket.key }}
        onExit={async () => {}}
      />,
      { width: 100, height: 40, exitOnCtrlC: false },
    );
  });

  // oxlint-disable-next-line visor/comments -- OpenTUI throws OutputBusy for a held frame
  // Read in the same step, before the window draws itself again and holds the frame.
  const drawn = async () => {
    let frame = '';

    await act(async () => {
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
      await setup.renderOnce();
      frame = setup.captureCharFrame();
    });

    return frame;
  };

  const until = async <T,>(ready: (frame: string) => T | undefined | false) => {
    for (let draw = 0; draw < DRAWS; draw += queryClient.isFetching() ? 0 : 1) {
      const found = ready(await drawn());

      if (found) return found;
    }

    throw new Error(`Never came up:\n${await drawn()}`);
  };

  const sees = (text: string) => until((frame) => frame.includes(text));

  const find = async (text: string) => {
    const rows = (await until((frame) => frame.includes(text) && frame)).split('\n');
    const row = rows.findIndex((line) => line.includes(text));

    return { row, column: Bun.stringWidth((rows[row] ?? '').split(text)[0] ?? '') };
  };

  const clickWith = async (text: string, button: MouseButton) => {
    const { column, row } = await find(text);

    await act(async () => setup.mockMouse.click(column, row, button));
  };

  const leave = async () => {
    await act(async () => setup.renderer.destroy());
    queryClient.clear();
    await backend.close();
  };

  return {
    show,
    showDashboard: (next: Dashboard) => backend.show('/api/events', next),
    showNeeds: (needs: Needs) => backend.show(API_PATHS.needsEvents, needs),
    tell: (event: string, data: unknown) => backend.send(PUSH_NOTICES_PATH, event, data),
    reconnectNotices: () =>
      act(async () => {
        const back = backend.reopened(PUSH_NOTICES_PATH);

        backend.drop(PUSH_NOTICES_PATH);
        await back;
      }),
    look: (way: 'focus' | 'blur') => act(async () => setup.renderer.emit(way)),
    resize: (width: number) => act(async () => setup.resize(width, 40)),
    rung,
    frame: drawn,
    until,
    sees,
    seesIn: (color: string, text: string) =>
      until(() =>
        setup
          .captureSpans()
          .lines.some((line) =>
            line.spans.some((span) => span.text.includes(text) && hexOf(span.fg) === color),
          ),
      ),
    gone: (text: string) => until((frame) => !frame.includes(text)),
    sent: (action: string) =>
      until(() => backend.sent.find((entry) => entry.path === `${path}/${action}`)?.body),
    wasSent: (action: string) => backend.sent.some((entry) => entry.path === `${path}/${action}`),
    posted: (route: string) =>
      until(() => backend.sent.find((entry) => entry.path === route)?.body),
    postedAll: (route: string, count: number) =>
      until(() => {
        const all = backend.sent.filter((entry) => entry.path === route);

        return all.length >= count && all.map(({ body }) => body);
      }),
    lastPosted: (route: string) => backend.sent.findLast((entry) => entry.path === route)?.body,
    sentAll: (action: string, count: number) =>
      until(() => {
        const all = backend.sent.filter((entry) => entry.path === `${path}/${action}`);

        return all.length >= count && all.map(({ body }) => body);
      }),
    opened: (link: string) => until(() => backend.opened.find((url) => url.endsWith(link))),
    wasPosted: (route: string) => backend.sent.some((entry) => entry.path === route),
    refusePath: backend.refuse,
    allowPath: backend.allow,
    refuse: (action: string, error: string) => backend.refuse(`${path}/${action}`, error),
    allow: (action: string) => backend.allow(`${path}/${action}`),
    rowOf: async (text: string) => (await find(text)).row,
    press: (key: string, modifiers?: { ctrl?: boolean; meta?: boolean; shift?: boolean }) =>
      act(async () => {
        const { promise, resolve } = Promise.withResolvers<unknown>();

        setup.renderer.keyInput.prependListener('keypress', resolve);
        setup.mockInput.pressKey(key, modifiers);
        await promise;
        setup.renderer.keyInput.off('keypress', resolve);
      }),
    type: (text: string) => act(async () => setup.mockInput.typeText(text)),
    enter: () => act(async () => setup.mockInput.pressEnter()),
    click: (text: string) => clickWith(text, MouseButtons.LEFT),
    rightClick: (text: string) => clickWith(text, MouseButtons.RIGHT),
    drag: async (text: string) => {
      const { column, row } = await find(text);

      await act(async () => setup.mockMouse.drag(column, row, column + text.length, row));
    },
    paste: (text: string) => act(async () => setup.mockInput.pasteBracketedText(text)),
    leave,
    close: async () => {
      await leave();
      await rm(sharedStatePath('chat-drafts'), { recursive: true, force: true });
      await rm(sharedStatePath('chat-window.json'), { force: true });
    },
  };
};
