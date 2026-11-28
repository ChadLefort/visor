import { createHash } from 'node:crypto';

import type { TerminalChatQuestion } from '@visor/shared/terminal-chat';
import type { LiveTool } from '@visor/shared/types';

import { stripAnsiForMatch } from './match';

const SCREEN_PROMPT_CHARS = 2_000;

type PromptParts = { question?: TerminalChatQuestion; tools: readonly LiveTool[] };

/** What the agent's transcript says it is waiting on: its question, or the tool it wants to run. */
const parsedPrompt = ({ question, tools }: PromptParts) => {
  if (question)
    return JSON.stringify(
      question.questions.map((item) => [item.question, item.options.map(({ label }) => label)]),
    );

  const tool = tools.at(-1);

  return tool ? JSON.stringify([tool.id, tool.name, tool.arguments]) : undefined;
};

/** The bottom of a blocked screen, where a prompt Visor can't parse shows. */
const screenPrompt = (vt: string) => stripAnsiForMatch(vt).slice(-SCREEN_PROMPT_CHARS);

const promptIdOf = (paneKey: string, prompt: string) =>
  createHash('sha256').update(`${paneKey}|${prompt}`).digest('hex').slice(0, 16);

/** The id of what a blocked pane asks, from its transcript, else from its screen, if either reads. */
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
