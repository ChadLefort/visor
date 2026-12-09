import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { LinkedNow } from '@visor/shared/link/link';
import type { AgentPaneActivity } from '@visor/shared/notifications/push';

import { linkedActivity } from './activities';
import type { ActivitySend } from './activity-sync';
import type { PushConfig } from './config';
import { signRuns } from './envelope';
import { noteCredentials } from './phones';
import type { CredentialVerdict } from './phones';
import { apnsRelayOf, save } from './state';
import type { PushState } from './state';
import { atDesk } from './telling';

const DESK_RECHECK_MS = 30_000;

export type Looked = {
  dashboard: Dashboard;
  linked: LinkedNow;
  agents: AgentPaneActivity[] | undefined;
  now: number;
  quiet: ReadonlySet<string>;
};

// A Live Activity's push carries the credential of the phone it's on. Its token can reach here
// before the phone has registered, which waits on App Attest, so it's kept for the next try;
// a phone that goes away takes its activities with it.
const activitySender =
  (
    state: PushState,
    relay: NonNullable<ReturnType<typeof apnsRelayOf>>,
    verdicts: Map<string, CredentialVerdict>,
  ): ActivitySend =>
  async (activity, message) => {
    const phone = state.config.apnsDevices.find(({ token }) => token === activity.device);

    if (!phone) return 'failed';

    const result = await relay.send({
      type: 'liveactivity',
      token: activity.token,
      device: activity.device,
      environment: activity.environment,
      credential: phone.relayCredential,
      collapseId: message.collapseId,
      payload: {
        aps: {
          ...message.payload.aps,
          'content-state': signRuns(message.payload.aps['content-state'], phone.pushKey),
        },
      },
    });

    // In another environment than its phone's, the credential can't have been for it.
    if (activity.environment === phone.environment && (result === 'refused' || result === 'sent')) {
      verdicts.set(phone.token, {
        credential: phone.relayCredential,
        refused: result === 'refused',
      });
    }

    return result === 'refused' ? 'failed' : result;
  };

// Tokens registered while the pushes were out stay.
const dropEnded = async (
  state: PushState,
  before: PushConfig,
  kept: readonly { token: string }[],
) => {
  const dropped = new Set(
    [...before.activities, ...before.activityStarts].flatMap(({ token }) =>
      kept.some((entry) => entry.token === token) ? [] : [token],
    ),
  );

  if (!dropped.size) return;

  await save(state, {
    ...state.config,
    activities: state.config.activities.filter(({ token }) => !dropped.has(token)),
    activityStarts: state.config.activityStarts.filter(({ token }) => !dropped.has(token)),
  });
};

export const syncActivities = async (
  state: PushState,
  { dashboard, linked, agents, now, quiet }: Looked,
) => {
  const relay = apnsRelayOf(state);

  // It looks even with no activity yet, to know when each run began for one registered later.
  if (!relay) return;

  const before = state.config;
  const verdicts = new Map<string, CredentialVerdict>();
  const desk = await atDesk(state);

  const { activities, starts, holding } = await state.activities.sync({
    dashboard,
    linked,
    agents,
    now,
    activities: before.activities,
    starts: before.activityStarts,
    quiet,
    ...(desk ? { desk } : {}),
    send: activitySender(state, relay, verdicts),
  });

  await noteCredentials(state, verdicts);

  if (holding && state.read) {
    state.read = { ...state.read, until: Math.min(state.read.until, now + DESK_RECHECK_MS) };
  }

  await dropEnded(state, before, [...activities, ...starts]);
};

export const linkedActivities = async (state: PushState, dashboard: Dashboard) => {
  const now = Date.now();
  const quiet = await state.options.quietChats();

  return new Map(
    conversationsOf(dashboard).flatMap((ticket) => {
      const activity = linkedActivity(ticket, now, quiet.has(ticket.key));

      return activity ? [[ticket.key, activity] as const] : [];
    }),
  );
};

// oxlint-disable-next-line visor/comments -- linked instances answer over the network, which drops calls
// A linked instance that misses one brief call usually answers the next, so its last answer stands this long.
const LINKED_HOLD_MS = 2 * 60_000;

const holding = (state: PushState, linked: LinkedNow, now: number): LinkedNow => {
  for (const url of state.heard.keys()) {
    if (!linked.some(({ instance }) => instance.url === url)) state.heard.delete(url);
  }

  return linked.map((entry) => {
    const last = state.heard.get(entry.instance.url);

    if (!entry.error) {
      state.heard.set(entry.instance.url, { entry, at: now });

      return entry;
    }

    return last && now - last.at < LINKED_HOLD_MS ? last.entry : entry;
  });
};

export const linkedNow = async (state: PushState): Promise<LinkedNow> => {
  const { activities, activityStarts } = state.config;
  const keeps = Boolean(apnsRelayOf(state)) && activities.length + activityStarts.length > 0;
  const linked = keeps ? await state.options.link.now() : [];

  return holding(state, linked, Date.now());
};
