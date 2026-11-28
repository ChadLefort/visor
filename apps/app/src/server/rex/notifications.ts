import { basename } from 'node:path';

import { getLogger } from '@logtape/logtape';
import type { ApnsCategory, PushNotice } from '@visor/shared/push';
import { rexNoticePath, rexPaneKey, type RexStatus } from '@visor/shared/rex';
import type { TerminalChatQuestion } from '@visor/shared/terminal-chat';
import { TOOL_CATALOG, type ToolMetadata } from '@visor/shared/tool-catalog';
import type { LiveTool } from '@visor/shared/types';

import { clip } from '~/server/chats/text';
import type { TerminalChatPeek, TerminalChatService } from '~/server/terminal-chat/service';

import type { RexBridge, RexPaneInfo } from './bridge';
import { readRexPrompt, singleChoiceQuestion } from './respond';

const logger = getLogger(['visor', 'rex', 'notifications']);

// Agents that approve on their own block for a moment, so a pane has to stay blocked this long.
const DEFAULT_DEBOUNCE_MS = 250;
const DEFAULT_RECONNECT_MS = 10_000;

const COMMAND_KEYS = ['command', 'CommandLine', 'cmd'] as const;
const PATH_KEYS = ['path', 'file_path', 'Path', 'TargetFile', 'AbsolutePath'] as const;

const singleLine = (text: string) => text.replace(/\s+/g, ' ').trim();

const parseToolArgs = (raw: string): Record<string, unknown> | undefined => {
  if (!raw.trim()) return undefined;

  try {
    const parsed: unknown = JSON.parse(raw);

    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : undefined;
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
  const first = question.questions[0]!;
  const lines = [singleLine(first.question)];

  for (const [index, option] of first.options.slice(0, 4).entries()) {
    lines.push(`${index + 1}. ${singleLine(option.label)}`);
  }

  if (question.questions.length > 1) lines.push(`(+${question.questions.length - 1} more)`);

  return lines.join('\n');
};

export const buildRexBlockedNotice = ({
  session,
  block,
  info,
  peek,
  promptId,
}: {
  session: string;
  block: string;
  info: RexPaneInfo;
  peek?: TerminalChatPeek;
  promptId?: string;
}): PushNotice => {
  const folder = info.cwd ? basename(info.cwd) : undefined;
  const label = peek?.name || info.program || info.title || 'Terminal';
  const path = rexNoticePath(session, block);
  const tag = `rex:${block}`;

  if (peek?.question) {
    const category = questionCategory(peek.question);
    const title = folder ? `${label} has a question · ${folder}` : `${label} has a question`;

    return {
      title: clip(title, 120),
      body: clip(questionBody(peek.question), 300),
      path,
      tag,
      ...(category && promptId ? { category, promptId } : {}),
    };
  }

  const openTool = peek?.tools.at(-1);

  if (openTool) {
    const title = folder ? `${label} needs approval · ${folder}` : `${label} needs approval`;

    return {
      title: clip(title, 120),
      body: clip(toolPreview(openTool), 300),
      path,
      tag,
      ...(promptId ? { category: 'VISOR_REX_APPROVAL', promptId } : {}),
    };
  }

  const title = folder ? `${label} needs input · ${folder}` : `${label} needs input`;

  const detail =
    info.title && info.title !== label ? info.title : 'Waiting for approval or input in Rex';

  // Visor can't say what this pane asks, so the notice only opens it.
  return { title: clip(title, 120), body: clip(detail, 300), path, tag };
};

type RexNotifierOptions = {
  rex: Pick<RexBridge, 'hasSocket' | 'watchSocket' | 'sessions' | 'watch' | 'paneInfo' | 'screen'>;
  terminalChat: Pick<TerminalChatService, 'peekPane'>;
  announce: (notice: PushNotice) => void;
  isViewing?: (target: string) => boolean;
  debounceMs?: number;
  reconnectMs?: number;
};

const seedPaneStatuses = async (
  rex: Pick<RexBridge, 'sessions'>,
  knownStatus: Map<string, RexStatus>,
) => {
  const listed = await rex.sessions().catch(() => undefined);

  if (!listed?.available) return;

  for (const session of listed.sessions) {
    for (const window of session.windows) {
      for (const pane of window.panes) knownStatus.set(pane.id, pane.status);
    }
  }
};

const inspectAndAnnounce = async (
  options: Pick<RexNotifierOptions, 'rex' | 'terminalChat' | 'announce' | 'isViewing'>,
  knownStatus: ReadonlyMap<string, RexStatus>,
  isClosed: () => boolean,
  session: string,
  block: string,
) => {
  if (isClosed() || knownStatus.get(block) !== 'blocked') return;

  const paneKey = rexPaneKey(session, block);

  if (options.isViewing?.(paneKey)) return;

  try {
    const info = await options.rex.paneInfo(session, block);

    if (isClosed() || info.status !== 'blocked' || knownStatus.get(block) !== 'blocked') return;

    const { peek, promptId, parsed } = await readRexPrompt(
      options.rex,
      options.terminalChat,
      session,
      block,
      info,
    );

    if (isClosed() || knownStatus.get(block) !== 'blocked') return;

    options.announce(
      buildRexBlockedNotice({
        session,
        block,
        info,
        peek,
        promptId: parsed ? promptId : undefined,
      }),
    );
  } catch (error) {
    logger.debug('Could not inspect blocked Rex pane {block}: {error}', { block, error });
  }
};

/**
 * Follows Rex's pane status stream and pushes a notification whenever a pane transitions into the
 * `blocked` state, enriched with the active agent's pending question or approval details. It
 * connects when Rex's socket is there or appears, and retries only while the socket stays.
 */
export const createRexBlockedNotifier = (options: RexNotifierOptions) => {
  const { rex, debounceMs = DEFAULT_DEBOUNCE_MS, reconnectMs = DEFAULT_RECONNECT_MS } = options;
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

  const handleStatus = (block: string, status: RexStatus, session: string) => {
    const previous = knownStatus.get(block);

    knownStatus.set(block, status);

    if (status !== 'blocked') return clearPending(block);

    if (previous === 'blocked' || pending.has(block)) return;

    const timer = setTimeout(() => {
      pending.delete(block);
      void inspectAndAnnounce(options, knownStatus, () => closed, session, block);
    }, debounceMs);

    timer.unref?.();
    pending.set(block, timer);
  };

  const retry = () => {
    if (closed || retryTimer || !rex.hasSocket()) return;

    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      void connect();
    }, reconnectMs);
    retryTimer.unref?.();
  };

  const connect = async () => {
    if (closed || stopWatch || !rex.hasSocket()) return;

    await seedPaneStatuses(rex, knownStatus);

    if (closed || stopWatch) return;

    stopWatch = rex.watch({
      status: handleStatus,
      ended: () => {
        stopWatch = undefined;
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
