import { createHash } from 'node:crypto';

import type { LiveTool } from '@visor/shared/chats/transcript';
import type {
  TerminalChatKeyStep,
  TerminalChatQuestion,
} from '@visor/shared/terminal/terminal-chat';

import type { ScreenApproval, TranscriptAdapter } from './adapters/types';
import { stripAnsiForMatch } from './match';

const SCREEN_PROMPT_CHARS = 2000;

const ENTER: TerminalChatKeyStep[] = [{ kind: 'key', key: 'enter' }];

export type BlockedPrompt = {
  promptId?: string;
  parsed: boolean;
  question?: TerminalChatQuestion;
  approval?: ScreenApproval;
  allow?: TerminalChatKeyStep[];
};

type Asked = Pick<BlockedPrompt, 'question' | 'approval'>;

type ScreenReaders = Pick<TranscriptAdapter, 'screenQuestion' | 'screenApproval'>;

const askedOnScreen = (
  screen: string,
  { screenQuestion, screenApproval }: ScreenReaders,
): Asked => {
  const question = screenQuestion?.(screen);

  return question ? { question } : { approval: screenApproval?.(screen) };
};

const promptText = ({ question, approval }: Asked, tool: LiveTool | undefined) => {
  if (question) {
    return JSON.stringify(
      question.questions.map((item) => [item.question, item.options.map(({ label }) => label)]),
    );
  }

  if (approval) return JSON.stringify([approval.name, approval.detail]);

  return tool && JSON.stringify([tool.id, tool.name, tool.arguments]);
};

const promptIdOf = (paneKey: string, prompt: string) =>
  createHash('sha256').update(`${paneKey}|${prompt}`).digest('hex').slice(0, 16);

export const readPrompt = async (
  paneKey: string,
  { question, tools }: { question?: TerminalChatQuestion; tools: readonly LiveTool[] },
  readers: ScreenReaders,
  readScreen: () => Promise<string | undefined> | string | undefined,
): Promise<BlockedPrompt> => {
  const tool = tools.at(-1);
  const readsScreen = Boolean(readers.screenQuestion ?? readers.screenApproval);
  const written = question ?? (readsScreen ? undefined : tool);

  const screen = written
    ? ''
    : ((await Promise.resolve()
        .then(readScreen)
        .catch(() => undefined)) ?? '');

  const asked = question ? { question } : askedOnScreen(screen, readers);
  const known = promptText(asked, tool);
  const prompt = known ?? stripAnsiForMatch(screen).slice(-SCREEN_PROMPT_CHARS);

  return {
    ...asked,
    promptId: prompt ? promptIdOf(paneKey, prompt) : undefined,
    parsed: known !== undefined,
    allow: readers.screenApproval ? asked.approval?.allow : ENTER,
  };
};
