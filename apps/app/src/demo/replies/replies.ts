import type { TextContent, ToolCall, TranscriptContext } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxText, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';

export type Message = TranscriptContext['messages'][number];

export type Call = { say: string; name: string; args: ToolCall['arguments'] };

export const textOf = (message: Message) =>
  typeof message.content === 'string'
    ? message.content
    : message.content
        .filter((block): block is TextContent => block.type === 'text')
        .map((block) => block.text)
        .join('\n');

export const stageIn = (message: Message) =>
  [...textOf(message).matchAll(/## Stage: ([a-z][a-z0-9-]*)/g)].at(-1)?.[1];

export const resultsIn = (messages: Message[]) =>
  messages.filter(({ role }) => role === 'toolResult').length;

export const reply = (say: string, call?: ToolCall) =>
  call
    ? fauxAssistantMessage([fauxText(say), call], { stopReason: 'toolUse' })
    : fauxAssistantMessage(say);

export const callTool = (say: string, name: string, args: ToolCall['arguments']) =>
  reply(say, fauxToolCall(name, args));

export type Asked = {
  owner: string[];
  messages: Message[];
  results: number;
  prompt?: string;
};

export type ChatReply = (asked: Asked) => ReturnType<typeof reply> | undefined;
