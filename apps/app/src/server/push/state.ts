import type { Dashboard } from '@visor/shared/home/dashboard';
import type { Instance } from '@visor/shared/link/instances';
import type { LinkedNow } from '@visor/shared/link/link';
import type { HeldReminders } from '@visor/shared/needs-you/needs-you-calendar';
import type { Needs } from '@visor/shared/needs-you/needs-you-rows';
import type {
  AgentPaneActivity,
  PushCleared,
  RelayedNotice,
  ShownNotice,
} from '@visor/shared/notifications/push';

import type { SecretRow } from '~/server/database/secret-rows';
import type { createSerial } from '~/server/runtime/serialize';

import type { createActivitySync } from './activity-sync';
import type { createApnsRelaySender } from './apns';
import type { PushConfig } from './config';
import type { Desk } from './desk';
import type { createNoticeWatch } from './notices';
import type { createPresence } from './presence';
import type { createRenewals } from './renewal';

export type PushOptions = {
  row: SecretRow;
  dashboard: () => Promise<Dashboard>;
  /**
   * How many commits could have changed the dashboard. A poll with the same count as the last, and
   * no snooze ended since, has nothing new to tell.
   */
  commits: () => number;
  quietChats: () => Promise<ReadonlySet<string>>;
  agentPanes: () => AgentPaneActivity[] | undefined;
  needs: () => Promise<Pick<Needs, 'rows' | 'loading'>>;
  /** Whether Home Assistant's or Google's calendars are read, which change without a commit. */
  externalCalendars: () => Promise<boolean>;
  instances: () => Promise<Instance[]>;
  link: {
    forward: () => string | undefined;
    forwardNotice: (notice: RelayedNotice) => Promise<void>;
    held: () => HeldReminders;
    askLeader: () => Promise<unknown>;
    now: () => Promise<LinkedNow>;
    desks: () => Promise<{ instance: string; active: boolean; visor: boolean }[]>;
    desktops: (notice: ShownNotice, except?: string) => Promise<string[]>;
    clearElsewhere: (cleared: PushCleared, except?: string) => Promise<void>;
    self: () => string | undefined;
  };
  desk?: Desk;
  fetch?: typeof fetch;
  apnsRelayUrl?: string;
};

export type PushState = {
  options: PushOptions;
  watch: ReturnType<typeof createNoticeWatch>;
  presence: ReturnType<typeof createPresence>;
  relayUrl?: string;
  apnsRelay?: ReturnType<typeof createApnsRelaySender>;
  activities: ReturnType<typeof createActivitySync>;
  renewals: ReturnType<typeof createRenewals>;
  config: PushConfig;
  relayLimits: Map<string, () => boolean>;
  polling: boolean;
  listening: boolean;
  read?: { commits: number; held: string; looked: string; until: number };
  leaderAsked: ReadonlySet<string>;
  heard: Map<string, { entry: LinkedNow[number]; at: number }>;
  listeners: Set<NoticeListener>;
  startError?: string;
  badge?: number;
  quietTurn: ReturnType<typeof createSerial>;
};

export type NoticeListener = {
  desktop: boolean;
  terminal?: string;
  reportsFocus?: boolean;
  show: (notice: ShownNotice) => boolean;
  withdraw: (ids: string[]) => void;
};

export const apnsRelayOf = (state: PushState) =>
  state.config.apnsEnabled ? state.apnsRelay : undefined;

export const save = async (state: PushState, next: PushConfig) => {
  state.config = next;
  await state.options.row.write(next);
};
