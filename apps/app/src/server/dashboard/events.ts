import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { LiveDoc } from '@earendil-works/pi-durable';
import type { ConversationId, LiveState } from '@earendil-works/pi-durable';
import type { AgentStatus } from '@visor/shared/chats/conversation';
import type { Message } from '@visor/shared/chats/transcript';
import { wantsImageRefs } from '@visor/shared/images/attachments';
import { INSTANCES_EVENT, LINK_EVENT, LINKED_NOW_EVENT } from '@visor/shared/link/instances';
import { SSE_EVENTS, VIEW_STREAMS } from '@visor/shared/streams/transport';
import type { DashboardWindow } from '@visor/shared/streams/transport';
import type { TerminalHarnessEvent } from '@visor/shared/terminal/terminal-harness';

import { viewStream } from '~/lib/http/view-stream.server';
import type { ViewStreams } from '~/lib/http/view-stream.server';
import { createPromiseCache } from '~/server/cache/promises';
import type { Application } from '~/server/runtime/application.ts';
import { conversationCommits } from '~/server/runtime/commits';
import { liveText, liveThinking } from '~/server/runtime/snapshot/snapshot';
import { GUEST_ASKS_EVENT, GUEST_MEMORY_EVENT } from '~/server/vm-visors/guest-route';

import { followReplyPace } from './reply-pace';

type ReplyPaces = ReturnType<typeof followReplyPace>;

// Every message on every tick, so a plain look rather than a schema.
const runningShell = (item: unknown) =>
  typeof item === 'object' &&
  item !== null &&
  (item as Partial<Message>).shell?.status === 'running';

/**
 * How long one dashboard read serves other streams at the same commit count: about one tick, so
 * a desktop window and a phone read once between them.
 */
const SHARED_READ_MS = 750;

type EventsContext = ViewStreams & {
  app: Application;
  authenticated: (request: Request) => Promise<boolean>;
  finish: (request: Request) => (() => void) | undefined;
};

type ProviderUsage = AgentStatus['providerUsage'];

// A read in flight keeps the readings in hand as they were shown, since it mostly lands on the
// same limits.
const settledUsage = (usage: ProviderUsage, shown: ProviderUsage): ProviderUsage =>
  usage?.state === 'loading' &&
  usage.account &&
  shown?.account &&
  shown.state !== 'loading' &&
  shown.providerId === usage.providerId
    ? {
        ...usage,
        state: shown.state,
        stale: shown.stale,
        account: { ...usage.account, stale: shown.account.stale },
      }
    : usage;

const snapshotReader = (
  read: ReturnType<Application['conversations']['follow']>,
  live: () => Readonly<LiveState> | undefined,
  pace: ReplyPaces,
) => {
  let agent: AgentStatus | undefined;
  let previous: string | undefined;

  return async () => {
    const value = await read(live());

    pace.read(value.partial.length);

    const next = value.agent.providerUsage
      ? {
          ...value.agent,
          providerUsage: settledUsage(value.agent.providerUsage, agent?.providerUsage),
        }
      : value.agent;

    // Usage is read again every few minutes while a conversation is open, and its age advances
    // between reads. A new read of the same limits waits for another change to carry its time.
    const data = JSON.stringify(next, (key, entry: unknown) =>
      key === 'cacheAgeMs' || key === 'observedAt' ? undefined : entry,
    );

    if (agent && data === previous) return { ...value, agent };

    agent = next;
    previous = data;

    return { ...value, agent: next };
  };
};

// Nothing yet, its thinking, or its text.
const replyShows = (live: Readonly<LiveState>) => {
  if (liveText(live)) return 2;

  return liveThinking(live) ? 1 : 0;
};

/**
 * How often a conversation's live state has changed since its stream opened. Pi Durable stores a
 * reply's streaming text and tool output about once a second, so the stored commits alone would
 * show them in steps; the live state changes as each part streams.
 */
const followLive = (app: Application, conversationId: ConversationId, pace: ReplyPaces) => {
  let changes = 0;
  let stopped = false;
  let shown = 0;
  let firstWords = () => {};
  let observation: { detach: () => void } | undefined;
  let latest: Readonly<LiveState> | undefined;

  void app.harness
    .observeDoc(
      LiveDoc,
      conversationId,
      {
        advance: (call) => {
          changes++;
          latest = call.kind === 'value' && !call.retired ? call.value : undefined;

          if (latest) pace.live(liveText(latest).length);

          const showing = latest ? replyShows(latest) : 0;

          if (showing > shown) firstWords();

          shown = showing;
        },
        end: () => {
          latest = undefined;
        },
      },
      BACKGROUND_CONTEXT,
    )
    .then((attached) => {
      if (stopped) attached?.detach();
      else {
        observation = attached;

        // oxlint-disable-next-line visor/comments -- Pi Durable may advance before observeDoc resolves
        // Calls that came before it was attached are later than the value it attached with.
        if (!changes) latest = attached?.value;
      }
    })
    .catch(() => {
      // Without it, the stream still follows the stored commits.
    });

  return {
    changes: () => changes,
    latest: () => latest,
    /** Tells `listener` as a reply starts to show its thinking, and again as it starts its text. */
    onFirstWords: (listener: () => void) => {
      firstWords = listener;

      return () => {
        firstWords = () => {};
      };
    },
    stop: () => {
      stopped = true;
      observation?.detach();
      pace.end();
    },
  };
};

// A conversation's stream rereads after a commit to it or its subagents, or to the board that
// finds it by key, not while another conversation streams its reply.
const snapshotStream =
  (context: EventsContext) => (request: Request, key: string, conversationId: ConversationId) => {
    const { app, authenticated, finish } = context;
    const pace = followReplyPace();
    const live = followLive(app, conversationId, pace);
    const finished = finish(request);
    const imageRefs = wantsImageRefs(request.headers);

    return viewStream(context, request, {
      event: VIEW_STREAMS.snapshot.event,
      value: snapshotReader(
        app.conversations.follow(key, conversationId, imageRefs ? { imageRefs: true } : undefined),
        live.latest,
        pace,
      ),
      authorized: () => authenticated(request),
      intervalMs: 150,
      commits: () =>
        conversationCommits(app.commits, conversationId) +
        conversationCommits(app.commits, app.root.id) +
        live.changes(),
      // The rest of a reply keeps the interval's pace, but its first words don't wait for a tick.
      watch: live.onFirstWords,
      onClose: () => {
        live.stop();
        finished?.();
      },
      // Streaming text and tool output change many times a second; the messages far less often.
      split: 'messages',
      // Each message comes from a stored entry, which never changes, but for a shell command's,
      // which shows how it ended once it has; its output streams in `shells` meanwhile.
      stable: (item) => !runningShell(item),
      notices: (notify) =>
        app.browserExtension.control.subscribe((changed) => {
          if (changed === key) notify(VIEW_STREAMS.snapshot.notice, { key });
        }),
    });
  };

export const createEvents = (context: EventsContext) => {
  const { app, authenticated, finish } = context;

  const dashboardReads = createPromiseCache<number, Awaited<ReturnType<Application['dashboard']>>>({
    ttlMs: SHARED_READ_MS,
  });

  const readDashboard = () => dashboardReads.read(app.commits.settled, () => app.dashboard());

  const dashboard = (request: Request, window?: DashboardWindow) => {
    // A desktop window's stream doubles as its signal that the inline browser pane is available.
    // Another computer's window names that computer instead, and its pane is never this one's.
    const release = window && app.browser.connectWindow(window);

    const finished = finish(request);

    return viewStream(context, request, {
      event: VIEW_STREAMS.dashboard.event,
      value: readDashboard,
      authorized: () => authenticated(request),
      intervalMs: 750,
      // A reply's streaming text shows only in its conversation, so it doesn't wake the dashboard.
      commits: () => app.commits.settled,
      watch: (changed) =>
        app.settings.appearance.watch(() => {
          dashboardReads.clear();
          changed();
        }),
      notices: (notify) => {
        const pairings = app.browserExtension.pairings.subscribe(() =>
          notify(VIEW_STREAMS.dashboard.notice, {}),
        );

        const harnesses = app.terminals.watchHarnesses((terminalId, status) =>
          notify(SSE_EVENTS.terminalHarness, { terminalId, status } satisfies TerminalHarnessEvent),
        );

        const instances = app.settings.instances.watch(() => notify(INSTANCES_EVENT, {}));
        const linked = app.link.watchLinked(() => notify(LINKED_NOW_EVENT, {}));
        const vms = app.link.watchVms(() => notify(LINK_EVENT, {}));
        const settings = app.settings.watch(() => notify(SSE_EVENTS.settingsChanged, {}));

        const memory = app.chats.forHost?.memory.watch((waiting) =>
          notify(GUEST_MEMORY_EVENT, { waiting }),
        );

        const asks = app.chats.forHost?.asks.watch(() => notify(GUEST_ASKS_EVENT, {}));

        return () => {
          pairings();
          harnesses();
          instances();
          linked();
          vms();
          settings();
          memory?.();
          asks?.();
        };
      },
      onClose: () => {
        release?.();
        finished?.();
      },
    });
  };

  return { dashboard, snapshot: snapshotStream(context) };
};

export type Events = ReturnType<typeof createEvents>;
