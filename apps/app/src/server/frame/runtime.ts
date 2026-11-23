import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ArchivedPage, ArchivedQuery } from '@visor/shared/archive';
import type { Dashboard } from '@visor/shared/dashboard';
import type { FrameChat } from '@visor/shared/frame';
import type { HomeWeather } from '@visor/shared/integrations/home-assistant';
import type { LinkedNow, LinkView } from '@visor/shared/link';
import { mentionInstances } from '@visor/shared/mentions';
import type { Message } from '@visor/shared/types';

import { readActiveTheme } from '@/server/appearance/appearance';
import { machineTimeZone } from '@/server/chats/day-chats';
import type { SecretRows } from '@/server/database/secret-rows';
import { snoozeConversation } from '@/server/notices/cleared';
import { updateNeedDismissals } from '@/server/notices/need-dismissals';
import type { FeatureContext } from '@/server/runtime/feature-context';
import type { SettingsRepository } from '@/server/settings/repository';
import type { TodoActions } from '@/server/todos/actions';

import type { FrameAuthoritiesSource } from './authorities';
import type { FrameLan } from './pairing';
import {
  createFrame,
  type FrameDependencies,
  type FramePhotoLibrary,
  type FrameServersSource,
} from './service';

/** What the frame reads from and does through Home Assistant (home-assistant/frame/runtime.ts). */
type FrameHomeAssistant = Pick<
  FrameDependencies,
  'home' | 'voice' | 'forecast' | 'history' | 'camera' | 'cameraEvents' | 'listen' | 'unlisten'
>;

/** The parts of Visor the frame reads and acts through, each the app's own. */
export type FrameApplication = {
  dashboard: () => Promise<Dashboard>;
  /** The linked instances, whose work Today lists beside this one's and whose chats it opens. */
  link: {
    linkedNow: () => Promise<LinkedNow>;
    frameChatOn: (url: string, key: string) => Promise<FrameChat | undefined>;
    view: () => LinkView;
  };
  /** Archived conversations, a page at a time, which the dashboard leaves out. */
  archived: (query: ArchivedQuery) => Promise<ArchivedPage>;
  commits: { settled: number };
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
  notices: FeatureContext;
  settings: { appearance: SettingsRepository['appearance'] };
  homeAssistant: { weather: () => Promise<HomeWeather | null>; frame?: FrameHomeAssistant };
  immich?: FramePhotoLibrary;
  beszel?: { frame: FrameServersSource };
};

export const openFrame = (
  app: FrameApplication,
  {
    secrets,
    lan,
    authorities,
    appFolder,
  }: {
    secrets: SecretRows;
    lan: () => FrameLan | undefined;
    authorities: FrameAuthoritiesSource;
    appFolder: string;
  },
) => {
  return createFrame({
    secrets,
    lan,
    authorities,
    appFolder,
    dashboard: app.dashboard,
    commits: () => app.commits.settled,
    weather: app.homeAssistant.weather,
    linked: () => app.link.linkedNow(),
    linkedChat: (url, key) => app.link.frameChatOn(url, key),
    archived: async (keys) => (await app.archived({ keys, limit: keys.length })).items,
    messages: async (key) => (await app.conversations.snapshot(key)).messages,
    instances: () => mentionInstances(app.link.view()),
    timeZone: machineTimeZone,
    theme: {
      read: () => readActiveTheme(app.settings.appearance),
      watch: app.settings.appearance.watch,
    },
    ...app.homeAssistant.frame,
    ...(app.immich ? { photos: app.immich } : {}),
    ...(app.beszel ? { servers: app.beszel.frame } : {}),
    operations: {
      approve: (key) => app.conversations.approve(key),
      reply: async (key, content, requestId) => {
        await app.conversations.message(key, content, 'steer', requestId, []);
      },
      snooze: async (key, until) => {
        await snoozeConversation(app.notices, { key, until });
      },
      dismiss: async (dismissal) => {
        await updateNeedDismissals(app.notices, { add: [dismissal] });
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
