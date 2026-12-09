import * as z from 'zod/mini';

import type { Message } from '../chats/transcript';
import { callFlag, TOOL_NAMES } from '../tools/tool-catalog';
import { MAX_PARSE_LENGTH } from '../wire';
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

const PERMISSION_OPTIONS = [{ label: PERMISSION_ALLOW }, { label: PERMISSION_DECLINE }];

export const outsidePrompt = (asked: AskedQuestion): AskedQuestion =>
  asked.command ? { question: `${asked.question}\n\n${asked.command}`, options: [] } : asked;

const readAskedQuestion = (input: unknown): AskedQuestion | undefined => {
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

const parse = (text: string): unknown => {
  if (text.length > MAX_PARSE_LENGTH) return undefined;

  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

// oxlint-disable-next-line visor/comments
// Questions from other agents' transcripts carry no flag, and every one of them waits.
export const askMode = ({
  toolName,
  toolArguments,
}: Pick<Message, 'toolName' | 'toolArguments'>) => {
  if (toolName !== TOOL_NAMES.ask) return undefined;

  return callFlag(toolArguments, 'waiting') === false ? 'replies' : 'waiting';
};

export type OpenQuestion = AskedQuestion & { id: string };

export const openQuestion = (messages: readonly Message[]): OpenQuestion | undefined => {
  const refused = new Set(
    messages.flatMap((message) =>
      askMode(message) && message.toolPhase === 'result' && message.error && message.toolCallId
        ? [message.toolCallId]
        : [],
    ),
  );

  const call = messages.findLast(
    // A background subagent's report doesn't answer the owner's question.
    (message) =>
      (message.role === 'user' && message.source !== 'agent') ||
      (askMode(message) === 'waiting' &&
        message.toolArguments !== undefined &&
        !message.error &&
        !refused.has(message.toolCallId ?? '')),
  );

  if (call?.role !== 'tool') return undefined;

  const asked = readAskedQuestion(parse(call.toolArguments ?? ''));

  return asked && { id: call.id, ...asked };
};
