import { rexPaneKey, type RexRespond, type RexRespondResult } from '@visor/shared/rex';
import {
  encodeQuestionAnswers,
  type TerminalChatKeyStep,
  type TerminalChatQuestion,
  type TerminalChatQuestionItem,
} from '@visor/shared/terminal-chat';

import { readPromptId } from '~/server/terminal-chat/prompt';
import type { TerminalChatService } from '~/server/terminal-chat/service';
import { type Pause, writeKeySteps } from '~/server/terminals/key-steps';

import type { RexBridge, RexPaneInfo } from './bridge';

const STALE: RexRespondResult = { ok: false, stale: true };

export const singleChoiceQuestion = (
  question: TerminalChatQuestion | undefined,
): TerminalChatQuestionItem | undefined => {
  const first = question?.questions[0];

  return question && question.questions.length === 1 && first && !first.multiSelect
    ? first
    : undefined;
};

/** What a blocked pane asks: the agent's own words when its transcript has them, and the id of it. */
export const readRexPrompt = async (
  rex: Pick<RexBridge, 'screen'>,
  terminalChat: Pick<TerminalChatService, 'peekPane'>,
  session: string,
  block: string,
  info: RexPaneInfo,
) => {
  const paneKey = rexPaneKey(session, block);

  const peek = await terminalChat
    .peekPane({ paneKey, program: info.program, cwd: info.cwd, pid: info.pid })
    .catch(() => undefined);

  const { promptId, parsed } = await readPromptId(paneKey, peek, () =>
    rex.screen(session, block).then(({ vt }) => vt),
  );

  return { peek, promptId, parsed };
};

const stepsFor = (
  response: RexRespond,
  question: TerminalChatQuestion | undefined,
): TerminalChatKeyStep[] | undefined => {
  const single = singleChoiceQuestion(question);

  switch (response.kind) {
    case 'allow':
      return [{ kind: 'key', key: 'enter' }];
    case 'deny':
      return [{ kind: 'key', key: 'escape' }];
    case 'option':
      return question && single && response.index < single.options.length
        ? encodeQuestionAnswers(question, [{ selectedIndices: [response.index] }])
        : undefined;
    case 'reply':
      return question && single
        ? encodeQuestionAnswers(question, [{ selectedIndices: [], customText: response.text }])
        : [
            { kind: 'paste', text: response.text },
            { kind: 'key', key: 'enter' },
          ];
  }
};

/**
 * Answers a blocked Rex pane from a notification or the chat view, only while it still shows the
 * prompt the caller saw.
 */
export const respondToRexPane = async (
  rex: Pick<RexBridge, 'paneInfo' | 'write' | 'screen'>,
  terminalChat: Pick<TerminalChatService, 'peekPane'>,
  { session, block }: { session: string; block: string },
  response: RexRespond,
  pause?: Pause,
): Promise<RexRespondResult> => {
  const info = await rex.paneInfo(session, block);

  if (info.status !== 'blocked') return STALE;

  const prompt = await readRexPrompt(rex, terminalChat, session, block, info);

  if (!prompt.promptId || prompt.promptId !== response.promptId) return STALE;

  const steps = stepsFor(response, prompt.peek?.question);

  if (!steps) return STALE;

  await writeKeySteps((data) => rex.write(session, block, data), steps, pause);

  return { ok: true };
};
