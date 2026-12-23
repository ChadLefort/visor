import { basename } from 'node:path';

import { getLogger } from '@logtape/logtape';
import type { LiveTool } from '@visor/shared/chats/transcript';
import type { ApnsCategory, PushNotice } from '@visor/shared/notifications/push';
import { rexNoticePath, rexPaneKey } from '@visor/shared/rex/rex';
import type { RexStatus } from '@visor/shared/rex/rex';
import type { TerminalChatQuestion } from '@visor/shared/terminal/terminal-chat';
import { TOOL_CATALOG } from '@visor/shared/tools/tool-catalog';
import type { ToolMetadata } from '@visor/shared/tools/tool-catalog';
import { JsonObjectSchema } from '@visor/shared/wire';

import { clip } from '~/server/chats/text';
import type {
  TerminalChatPeek,
  TerminalChatPrompt,
  TerminalChatService,
} from '~/server/terminal-chat/service';

import { agentPaneActivity } from './agent-panes';
import type { AgentPanes } from './agent-panes';
import type { RexBridge, RexPaneInfo } from './bridge';
import { readRexPrompt, singleChoiceQuestion } from './respond';

const logger = getLogger(['visor', 'rex', 'notifications']);

// Agents that approve on their own block for a moment, so a pane has to stay blocked this long.
const DEBOUNCE_MS = 250;
const RECONNECT_MS = 10_000;

const COMMAND_KEYS = ['command', 'CommandLine', 'cmd'] as const;
const PATH_KEYS = ['path', 'file_path', 'Path', 'TargetFile', 'AbsolutePath'] as const;

const singleLine = (text: string) => text.replaceAll(/\s+/g, ' ').trim();

const parseToolArgs = (raw: string) => {
  if (!raw.trim()) return undefined;

  try {
    return JsonObjectSchema.safeParse(JSON.parse(raw)).data;
  } catch {
    return undefined;
  }
};

const stringArg = (args: Record<string, unknown> | undefined, keys: readonly string[]) => {
  if (!args) return undefined;

  for (const key of keys) {
    const value = args[key];

    if (typeof value === 'string' && value.trim()) return value.trim();
  }

  return undefined;
};

const toolLabel = (name: string) => {
  const entry = Object.hasOwn(TOOL_CATALOG, name)
    ? (TOOL_CATALOG as Record<string, ToolMetadata>)[name]
    : undefined;

  return entry?.label || name;
};

const toolPreview = (tool: LiveTool) => {
  const args = parseToolArgs(tool.arguments);
  const command = stringArg(args, COMMAND_KEYS);

  if (command) return `$ ${singleLine(command)}`;

  const path = stringArg(args, PATH_KEYS);

  if (path) return path;

  return `${toolLabel(tool.name)} waiting for approval`;
};

const questionCategory = (question: TerminalChatQuestion): ApnsCategory | undefined => {
  const first = singleChoiceQuestion(question);

  if (!first) return undefined;

  if (first.options.length === 2) return 'VISOR_REX_QUESTION_2';

  if (first.options.length === 3) return 'VISOR_REX_QUESTION_3';

  return 'VISOR_REX_QUESTION';
};

const questionBody = (question: TerminalChatQuestion) => {
  const [first] = question.questions;

  if (!first) return '';

  const lines = [singleLine(first.question)];

  for (const [index, option] of first.options.slice(0, 4).entries()) {
    lines.push(`${index + 1}. ${singleLine(option.label)}`);
  }

  if (question.questions.length > 1) lines.push(`(+${question.questions.length - 1} more)`);

  return lines.join('\n');
};

type PaneNotice = { session: string; block: string; info: RexPaneInfo; peek?: TerminalChatPeek };

type BlockedNotice = PaneNotice & { peek?: TerminalChatPrompt };

const WAITING: Record<NonNullable<RexPaneInfo['kind']>, string> = {
  permission: 'needs approval',
  question: 'has a question',
  auth: 'needs you to sign in',
};

const detailOf = (info: RexPaneInfo, label: string, otherwise: string) =>
  info.msg ?? (info.title && info.title !== label ? info.title : otherwise);

const paneNames = ({ session, block, info, peek }: PaneNotice) => ({
  folder: info.cwd ? basename(info.cwd) : undefined,
  label: peek?.name || info.program || info.title || 'Terminal',
  path: rexNoticePath(session, block),
  tag: `rex:${block}`,
});

const approvalBody = ({ approval, tools }: TerminalChatPrompt) => {
  if (approval) return [approval.name, approval.detail].filter(Boolean).join('\n');

  const openTool = tools.at(-1);

  return openTool && toolPreview(openTool);
};

const buildRexBlockedNotice = (pane: BlockedNotice): PushNotice => {
  const { info, peek } = pane;
  const promptId = peek?.parsed ? peek.promptId : undefined;
  const { folder: directory, label, path, tag } = paneNames(pane);

  if (peek?.question) {
    const category = questionCategory(peek.question);
    const title = directory ? `${label} has a question · ${directory}` : `${label} has a question`;

    return {
      title: clip(title, 120),
      body: clip(questionBody(peek.question), 300),
      path,
      tag,
      ...(category && promptId ? { category, promptId } : {}),
    };
  }

  const approval = peek && approvalBody(peek);

  if (approval) {
    const title = directory ? `${label} needs approval · ${directory}` : `${label} needs approval`;

    return {
      title: clip(title, 120),
      body: clip(approval, 300),
      path,
      tag,
      ...(promptId && peek.allow ? { category: 'VISOR_REX_APPROVAL', promptId } : {}),
    };
  }

  const waiting = info.kind ? WAITING[info.kind] : 'needs input';
  const title = directory ? `${label} ${waiting} · ${directory}` : `${label} ${waiting}`;
  const detail = detailOf(info, label, 'Waiting for approval or input in Rex');

  // Visor can't say what this pane asks, so the notice only opens it.
  return { title: clip(title, 120), body: clip(detail, 300), path, tag };
};

const buildRexDoneNotice = (pane: PaneNotice): PushNotice => {
  const { folder: directory, label, path, tag } = paneNames(pane);
  const title = directory ? `${label} is done · ${directory}` : `${label} is done`;

  const detail = detailOf(pane.info, label, 'Finished and waiting in Rex');

  return { title: clip(title, 120), body: clip(detail, 300), path, tag };
};

type RexNotifierOptions = {
  rex: Pick<RexBridge, 'hasSocket' | 'watchSocket' | 'sessions' | 'watch' | 'paneInfo' | 'screen'>;
  terminalChat: Pick<TerminalChatService, 'peekPane' | 'peekPrompt'>;
  announce: (notice: PushNotice) => Promise<void>;
  isViewing: (target: string) => boolean;
  agents: AgentPanes;
};

const seedPaneStatuses = async (
  rex: Pick<RexBridge, 'sessions'>,
  knownStatus: Map<string, RexStatus>,
  agent: (session: string, block: string) => Promise<void>,
) => {
  const listed = await rex.sessions().catch(() => undefined);
  const shown: Promise<void>[] = [];

  if (!listed?.available) return;

  for (const session of listed.sessions) {
    for (const window of session.windows) {
      for (const pane of window.panes) {
        knownStatus.set(pane.id, pane.status);

        if (pane.chatHarness) shown.push(agent(session.id, pane.id));
      }
    }
  }

  await Promise.all(shown);
};

type Noticed = 'blocked' | 'done';

const NOTICES: Record<
  Noticed,
  (
    options: Pick<RexNotifierOptions, 'rex' | 'terminalChat'>,
    pane: PaneNotice,
  ) => Promise<PushNotice>
> = {
  blocked: async ({ rex, terminalChat }, pane) => {
    const peek = await readRexPrompt(rex, terminalChat, pane.session, pane.block, pane.info);

    return buildRexBlockedNotice({ ...pane, peek });
  },
  done: async ({ terminalChat }, pane) => {
    const { info } = pane;

    const peek = await terminalChat
      .peekPane({
        paneKey: rexPaneKey(pane.session, pane.block),
        program: info.program,
        cwd: info.cwd,
        pid: info.pid,
      })
      .catch(() => undefined);

    return buildRexDoneNotice({ ...pane, peek });
  },
};

const noticed = (status: RexStatus, previous: RexStatus | undefined): status is Noticed =>
  status === 'blocked' || (status === 'done' && previous === 'working');

const inspectAndAnnounce = async (
  options: Pick<RexNotifierOptions, 'rex' | 'terminalChat' | 'announce' | 'isViewing'>,
  still: () => boolean,
  { session, block, status }: { session: string; block: string; status: Noticed },
) => {
  if (!still() || options.isViewing(rexPaneKey(session, block))) return;

  try {
    const info = await options.rex.paneInfo(session, block);

    if (!still() || info.status !== status) return;

    const notice = await NOTICES[status](options, { session, block, info });

    if (still()) void options.announce(notice);
  } catch (error) {
    logger.debug('Could not inspect Rex pane {block}: {error}', { block, error });
  }
};

const showAgent = async (
  { rex, agents }: Pick<RexNotifierOptions, 'rex' | 'agents'>,
  statusNow: () => RexStatus | undefined,
  { session, block }: { session: string; block: string },
) => {
  const status = statusNow();

  if (status !== 'working' && status !== 'blocked') return agents.saw(block, undefined);

  const info = await rex.paneInfo(session, block).catch(() => undefined);

  if (statusNow() !== status) return;

  agents.saw(
    block,
    info && agentPaneActivity(rexPaneKey(session, block), info, agents.since(block) ?? Date.now()),
  );
};

export const createRexNotifier = (options: RexNotifierOptions) => {
  const { rex } = options;
  const knownStatus = new Map<string, RexStatus>();
  const pending = new Map<string, ReturnType<typeof setTimeout>>();

  let closed = false;
  let stopWatch: (() => void) | undefined;
  let stopSocketWatch: (() => void) | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const clearPending = (block: string) => {
    const timer = pending.get(block);

    if (!timer) return;

    clearTimeout(timer);
    pending.delete(block);
  };

  const agentRow = (session: string, block: string) =>
    showAgent(options, () => (closed ? undefined : knownStatus.get(block)), { session, block });

  const handleStatus = (block: string, status: RexStatus, session: string) => {
    const previous = knownStatus.get(block);

    knownStatus.set(block, status);

    if (status === previous) return;

    clearPending(block);

    // oxlint-disable-next-line visor/comments
    // A pane blocks for a moment while its agent approves on its own, so a block shows once it holds.
    if (status !== 'blocked') void agentRow(session, block);

    if (!noticed(status, previous)) return;

    const still = () => !closed && knownStatus.get(block) === status;

    const timer = setTimeout(() => {
      pending.delete(block);

      if (status === 'blocked') void agentRow(session, block);

      void inspectAndAnnounce(options, still, { session, block, status });
    }, DEBOUNCE_MS);

    timer.unref?.();
    pending.set(block, timer);
  };

  const retry = () => {
    if (closed || retryTimer || !rex.hasSocket()) return;

    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      void connect();
    }, RECONNECT_MS);
    retryTimer.unref?.();
  };

  const connect = async () => {
    if (closed || stopWatch || !rex.hasSocket()) return;

    await seedPaneStatuses(rex, knownStatus, agentRow);
    options.agents.seeded();

    if (closed || stopWatch) return;

    stopWatch = rex.watch({
      status: handleStatus,
      ended: () => {
        stopWatch = undefined;
        options.agents.lost();
        retry();
      },
    });
  };

  return {
    start: () => {
      stopSocketWatch ??= rex.watchSocket(() => void connect());
      void connect();
    },
    close: () => {
      closed = true;
      stopSocketWatch?.();

      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = undefined;
      }

      for (const timer of pending.values()) clearTimeout(timer);

      pending.clear();
      stopWatch?.();
      stopWatch = undefined;
    },
  };
};
