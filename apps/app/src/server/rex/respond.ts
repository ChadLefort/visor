import { rexPaneKey } from '@visor/shared/rex/rex';
import type { RexRespond, RexRespondResult } from '@visor/shared/rex/rex';
import { encodeQuestionAnswers } from '@visor/shared/terminal/terminal-chat';
import type {
  TerminalChatKeyStep,
  TerminalChatQuestion,
  TerminalChatQuestionItem,
} from '@visor/shared/terminal/terminal-chat';

import type { TerminalChatPrompt, TerminalChatService } from '~/server/terminal-chat/service';

import type { RexBridge, RexPaneInfo } from './bridge';
import { typeIntoRexPane } from './pane-typing';

const STALE: RexRespondResult = { ok: false, stale: true };

export const singleChoiceQuestion = (
  question: TerminalChatQuestion | undefined,
): TerminalChatQuestionItem | undefined => {
  const first = question?.questions[0];

  return question && question.questions.length === 1 && first && !first.multiSelect
    ? first
    : undefined;
};

export const readRexPrompt = (
  rex: Pick<RexBridge, 'screen'>,
  terminalChat: Pick<TerminalChatService, 'peekPrompt'>,
  session: string,
  block: string,
  info: RexPaneInfo,
) =>
  terminalChat
    .peekPrompt({
      paneKey: rexPaneKey(session, block),
      program: info.program,
      cwd: info.cwd,
      pid: info.pid,
      readScreen: () => rex.screen(session, block).then(({ vt }) => vt),
    })
    .catch(() => undefined);

const stepsFor = (
  response: RexRespond,
  { question, allow }: TerminalChatPrompt,
): TerminalChatKeyStep[] | undefined => {
  const single = singleChoiceQuestion(question);

  switch (response.kind) {
    case 'allow':
      return allow;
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

export const respondToRexPane = async (
  rex: Pick<RexBridge, 'paneInfo' | 'withPane' | 'screen'>,
  terminalChat: Pick<TerminalChatService, 'peekPrompt' | 'typeMessage'>,
  pane: { session: string; block: string },
  response: RexRespond,
): Promise<RexRespondResult> => {
  const info = await rex.paneInfo(pane.session, pane.block);

  if (info.status !== 'blocked') return STALE;

  const prompt = await readRexPrompt(rex, terminalChat, pane.session, pane.block, info);

  if (!prompt?.promptId || prompt.promptId !== response.promptId) return STALE;

  const steps = stepsFor(response, prompt);

  if (!steps) return STALE;

  const message =
    response.kind === 'reply' && !singleChoiceQuestion(prompt.question)
      ? { text: response.text, images: 0 }
      : undefined;

  await typeIntoRexPane(rex, terminalChat, pane, steps, message);

  return { ok: true };
};
