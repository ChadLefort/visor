import { createHash } from 'node:crypto';

import type { LiveTool } from '@visor/shared/chats/transcript';
import type { TerminalChatQuestion } from '@visor/shared/terminal/terminal-chat';

import { stripAnsiForMatch } from './match';

const SCREEN_PROMPT_CHARS = 2000;

type PromptParts = { question?: TerminalChatQuestion; tools: readonly LiveTool[] };

const parsedPrompt = ({ question, tools }: PromptParts) => {
  if (question) {
    return JSON.stringify(
      question.questions.map((item) => [item.question, item.options.map(({ label }) => label)]),
    );
  }

  const tool = tools.at(-1);

  return tool ? JSON.stringify([tool.id, tool.name, tool.arguments]) : undefined;
};

const screenPrompt = (vt: string) => stripAnsiForMatch(vt).slice(-SCREEN_PROMPT_CHARS);

const promptIdOf = (paneKey: string, prompt: string) =>
  createHash('sha256').update(`${paneKey}|${prompt}`).digest('hex').slice(0, 16);

export const readPromptId = async (
  paneKey: string,
  parts: PromptParts | undefined,
  readScreen: () => Promise<string | undefined> | string | undefined,
) => {
  const parsed = parts && parsedPrompt(parts);

  if (parsed) return { promptId: promptIdOf(paneKey, parsed), parsed: true };

  const screen = await Promise.resolve()
    .then(readScreen)
    .catch(() => undefined);

  const prompt = screen === undefined ? '' : screenPrompt(screen);

  return { promptId: prompt ? promptIdOf(paneKey, prompt) : undefined, parsed: false };
};
