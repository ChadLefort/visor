import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { FrameChatWords } from '@visor/frame-shared/wire/frame';
import type { ArchivedPage, ArchivedQuery } from '@visor/shared/chats/archive';
import type { Message } from '@visor/shared/chats/transcript';
import { mentionInstances } from '@visor/shared/composer/mentions';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { HomeWeather } from '@visor/shared/integrations/home-assistant';
import type { LinkView } from '@visor/shared/link/link';
import { localTimeZone } from '@visor/shared/time/time-zone';

import { readActiveTheme } from '~/server/appearance/appearance';
import type { SecretRows } from '~/server/database/secret-rows';
import type { LinkedNeedsNow } from '~/server/needs/linked-needs';
import { snoozeConversation } from '~/server/notices/cleared';
import type { NoticeContext } from '~/server/notices/context';
import type { SettingsRepository } from '~/server/settings/repository';
import type { TodoActions } from '~/server/todos/actions';

import type { FrameAuthoritiesSource } from './authorities';
import type { FrameCalendarReader } from './calendar';
import type { FrameLan } from './pairing';
import { createFrame } from './service';
import type { FrameDependencies, FramePhotoLibrary, FrameServersSource } from './service';

type FrameHomeAssistant = Pick<
  FrameDependencies,
  'home' | 'voice' | 'forecast' | 'history' | 'camera' | 'cameraEvents' | 'listen' | 'unlisten'
>;

export type FrameApplication = {
  vmVisors: { keys: () => Promise<readonly string[]> };
  sharedDashboard: { read: () => Promise<Dashboard> };
  link: {
    linkedNow: () => Promise<LinkedNeedsNow>;
    watchLinked: (changed: () => void) => () => void;
    frameChatOn: (url: string, key: string) => Promise<FrameChatWords | undefined>;
    view: () => LinkView;
  };
  archived: (query: ArchivedQuery) => Promise<ArchivedPage>;
  watchCommits: (changed: () => void) => () => void;
  conversations: {
    approve: (key: string) => Promise<void>;
    message: (
      key: string,
      content: string,
      mode: 'steer',
      requestId: string,
      images: [],
    ) => Promise<unknown>;
    snapshot: (key: string) => Promise<{ messages: Message[] }>;
  };
  todos: Pick<TodoActions, 'completeTodo' | 'reopenTodo'>;
  calendar?: {
    listCalendarSources: FrameCalendarReader['read'];
    listCalendars: FrameCalendarReader['calendars'];
  };
  notices: NoticeContext;
  settings: { appearance: SettingsRepository['appearance'] };
  homeAssistant: { weather: () => Promise<HomeWeather | null>; frame?: FrameHomeAssistant };
  immich?: FramePhotoLibrary;
  beszel?: { frame: FrameServersSource };
};

const keptHere = async ({ vmVisors }: FrameApplication) => {
  const inVms = new Set(await vmVisors.keys());

  return ({ key }: { key: string }) => !inVms.has(key);
};

export const openFrame = (
  app: FrameApplication,
  {
    secrets,
    lan,
    authorities,
    appDirectory,
  }: {
    secrets: SecretRows;
    lan: () => FrameLan | undefined;
    authorities: FrameAuthoritiesSource;
    appDirectory: string;
  },
) => {
  return createFrame({
    secrets,
    lan,
    authorities,
    appDirectory,
    dashboard: async () => {
      const [dashboard, shown] = await Promise.all([app.sharedDashboard.read(), keptHere(app)]);
      const { tickets, chats } = dashboard;

      return {
        ...dashboard,
        tickets: tickets.filter(shown),
        ...(chats ? { chats: chats.filter(shown) } : {}),
      };
    },
    watchCommits: (changed) => app.watchCommits(changed),
    weather: app.homeAssistant.weather,
    linked: () => app.link.linkedNow(),
    watchLinked: (changed) => app.link.watchLinked(changed),
    linkedChat: (url, key) => app.link.frameChatOn(url, key),
    archived: async (keys) => {
      const [{ items }, shown] = await Promise.all([
        app.archived({ keys, limit: keys.length }),
        keptHere(app),
      ]);

      return items.filter(shown);
    },
    messages: async (key) => (await app.conversations.snapshot(key)).messages,
    instances: () => mentionInstances(app.link.view()),
    timeZone: localTimeZone,
    theme: {
      read: () => readActiveTheme(app.settings.appearance),
      watch: app.settings.appearance.watch,
    },
    ...app.homeAssistant.frame,
    ...(app.immich ? { photos: app.immich } : {}),
    ...(app.beszel ? { servers: app.beszel.frame } : {}),
    ...(app.calendar
      ? {
          calendar: {
            read: app.calendar.listCalendarSources,
            calendars: app.calendar.listCalendars,
          },
        }
      : {}),
    operations: {
      approve: (key) => app.conversations.approve(key),
      reply: async (key, content, requestId) => {
        await app.conversations.message(key, content, 'steer', requestId, []);
      },
      snooze: async (key, until) => {
        await snoozeConversation(app.notices, { key, until });
      },
      dismiss: async (dismissal) => {
        await app.notices.dismissals.change({ add: [dismissal] });
      },
      completeTodo: async (id, revision) => {
        await app.todos.completeTodo(id, { revision }, undefined, BACKGROUND_CONTEXT);
      },
      reopenTodo: async (id, revision) => {
        await app.todos.reopenTodo(id, { revision }, undefined, BACKGROUND_CONTEXT);
      },
    },
  });
};
