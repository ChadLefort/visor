import * as z from 'zod/mini';

import { callFlag, currentToolName, TOOL_NAMES } from '../tools/tool-catalog';
import type { Message } from '../types';
import { PERMISSION_ALLOW, PERMISSION_DECLINE } from './agent-access';

const QuestionSchema = z.object({
  question: z.string(),
  options: z.optional(z.array(z.unknown())),
  command: z.catch(z.optional(z.string()), undefined),
});

const OptionSchema = z.object({
  label: z.string(),
  description: z.catch(z.optional(z.string()), undefined),
});

export type AskedQuestion = {
  question: string;
  options: { label: string; description?: string }[];
  command?: string;
};

export const PERMISSION_OPTIONS = [{ label: PERMISSION_ALLOW }, { label: PERMISSION_DECLINE }];

export const outsidePrompt = (asked: AskedQuestion): AskedQuestion =>
  asked.command ? { question: `${asked.question}\n\n${asked.command}`, options: [] } : asked;

export const readAskedQuestion = (input: unknown): AskedQuestion | undefined => {
  const asked = QuestionSchema.safeParse(input);

  if (!asked.success) return undefined;

  const { question, command } = asked.data;

  if (command?.trim()) return { question, options: PERMISSION_OPTIONS, command };

  if (!asked.data.options) return undefined;

  const options = asked.data.options.flatMap((option) => {
    const offered = OptionSchema.safeParse(option);

    if (!offered.success) return [];

    const { label, description } = offered.data;

    return [{ label, ...(description === undefined ? {} : { description }) }];
  });

  return { question, options };
};

// oxlint-disable-next-line visor/comments
// Questions from other agents' transcripts carry no flag, and every one of them waits.
export const askMode = ({
  toolName,
  toolArguments,
}: Pick<Message, 'toolName' | 'toolArguments'>) => {
  if (!toolName || currentToolName(toolName) !== TOOL_NAMES.ask) return undefined;

  return callFlag(toolName, toolArguments, 'waiting') === false ? 'replies' : 'waiting';
};
