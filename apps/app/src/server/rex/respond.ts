import { rexPaneKey, type RexRespond, type RexRespondResult } from '@visor/shared/rex';
import {
  encodeQuestionAnswers,
  type TerminalChatKeyStep,
  type TerminalChatQuestion,
  type TerminalChatQuestionItem,
} from '@visor/shared/terminal-chat';

import type { TerminalChatService } from '@/server/terminal-chat/service';

import type { RexBridge } from './bridge';

const BRACKETED_PASTE_START = '\x1b[200~';
const BRACKETED_PASTE_END = '\x1b[201~';
const DEFAULT_STEP_SPACING_MS = 60;

const wait = (ms: number) =>
  ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve();

const encodeStep = (step: TerminalChatKeyStep) =>
  step.kind === 'paste' ? `${BRACKETED_PASTE_START}${step.text}${BRACKETED_PASTE_END}` : step.data;

const writeSteps = async (
  rex: Pick<RexBridge, 'write'>,
  session: string,
  block: string,
  steps: readonly TerminalChatKeyStep[],
  spacingMs: number,
) => {
  for (const [index, step] of steps.entries()) {
    if (index > 0) await wait(spacingMs);

    await rex.write(session, block, encodeStep(step));
  }
};

export const singleChoiceQuestion = (
  question: TerminalChatQuestion | undefined,
): TerminalChatQuestionItem | undefined => {
  const first = question?.questions[0];

  return question && question.questions.length === 1 && first && !first.multiSelect
    ? first
    : undefined;
};

/**
 * Applies a quick notification response (allow, deny, pick option, or reply) to a Rex pane,
 * refusing stale actions if the pane is no longer waiting in the `blocked` state.
 */
export const respondToRexPane = async (
  rex: Pick<RexBridge, 'paneInfo' | 'write'>,
  terminalChat: Pick<TerminalChatService, 'peekPane'>,
  { session, block }: { session: string; block: string },
  action: RexRespond,
  { spacingMs = DEFAULT_STEP_SPACING_MS }: { spacingMs?: number } = {},
): Promise<RexRespondResult> => {
  const info = await rex.paneInfo(session, block);

  if (info.status !== 'blocked') return { ok: false, stale: true };

  if (action.kind === 'allow') {
    await rex.write(session, block, '\r');

    return { ok: true };
  }

  if (action.kind === 'deny') {
    await rex.write(session, block, '\x1b');

    return { ok: true };
  }

  const peek = await terminalChat.peekPane({
    paneKey: rexPaneKey(session, block),
    program: info.program,
    cwd: info.cwd,
    pid: info.pid,
  });

  const question = peek?.question;
  const single = singleChoiceQuestion(question);

  if (action.kind === 'option') {
    if (!single || action.index >= single.options.length) return { ok: false, stale: true };

    const steps = encodeQuestionAnswers(question!, [{ selectedIndices: [action.index] }]);

    await writeSteps(rex, session, block, steps, spacingMs);

    return { ok: true };
  }

  const steps: TerminalChatKeyStep[] = single
    ? encodeQuestionAnswers(question!, [{ selectedIndices: [], customText: action.text }])
    : [
        { kind: 'paste', text: action.text },
        { kind: 'raw', data: '\r' },
      ];

  await writeSteps(rex, session, block, steps, spacingMs);

  return { ok: true };
};
