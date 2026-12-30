import { onTestFinished } from 'bun:test';
import { rm } from 'node:fs/promises';

import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';
import { sharedStatePath } from '@visor/cli-shared/cli/state';
import { API_PATHS } from '@visor/shared/api/api-paths';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { ticketPath } from '@visor/shared/chats/ticket-path';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { Needs } from '@visor/shared/needs-you/needs-you-rows';
import { PUSH_NOTICES_PATH } from '@visor/shared/notifications/push';
import { act } from 'react';

import type { Ring } from '../alerts/ring';
import { fixtureBackend } from '../backend/backend.fixture';
import { conversationFixture, dashboardFixture } from '../backend/conversation.fixture';
import { screensFixture } from './screens.fixture';

export const openChat = async (
  snapshot: ConversationSnapshot,
  answers?: Record<string, unknown>,
  dashboard = dashboardFixture(),
  definition = screensFixture,
) => {
  const backend = fixtureBackend(answers);
  const { key } = snapshot.ticket;
  const path = ticketPath(key);
  const kept = ['chat-drafts', 'chat-window.json'].map(sharedStatePath);
  const rung: Parameters<Ring>[0][] = [];

  const show = (next: ConversationSnapshot) =>
    backend.show(`${ticketPath(next.ticket.key)}/events`, next);

  backend.show('/api/events', dashboard);
  show(snapshot);

  const { leave: leaveShell, ...shell } = await openShell({
    definition,
    chats: backend.chats,
    ring: (alert) => rung.push(alert),
    initialView: { name: 'chat', key },
  });

  const { until } = shell;

  const leave = async () => {
    await leaveShell();
    await backend.close();
  };

  onTestFinished(async () => {
    await leave();
    await Promise.all(kept.map((path) => rm(path, { recursive: true, force: true })));
  });

  return {
    ...shell,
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
    rung,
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
    leave,
  };
};

export const openConversation = async (
  changes: Partial<ConversationSnapshot> = {},
  answers?: Record<string, unknown>,
) => {
  const chat = await openChat(conversationFixture(changes), answers);

  await chat.sees('Fix the login redirect');

  return chat;
};
