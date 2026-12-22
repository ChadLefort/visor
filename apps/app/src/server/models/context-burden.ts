import type { Message, Tool } from '@earendil-works/pi-ai';
import { getCurrentSystemMessage } from '@earendil-works/pi-ai/utils/transcript';
import type { ContextView } from '@earendil-works/pi-durable';
import type { BurdenItem, BurdenPart, ContextBurden } from '@visor/shared/chats/context-burden';

import { tokensFor } from './tokens';

const textOf = (content: Message['content']) =>
  typeof content === 'string'
    ? content
    : content.map((block) => (block.type === 'text' ? block.text : '')).join('');

const part = (label: string, items: BurdenItem[]): BurdenPart => {
  const shown = items.filter((item) => item.tokens > 0).toSorted((a, b) => b.tokens - a.tokens);

  return { label, tokens: shown.reduce((sum, item) => sum + item.tokens, 0), items: shown };
};

// Prompt sections as the owner knows them. Any other reads as its own name in plain words.
const SECTION_LABELS: Record<string, string> = {
  global_instructions: 'Global AGENTS.md',
  project_instructions: 'Project AGENTS.md',
  folder_instructions: 'Directory AGENTS.md',
  instructions: 'Conversation instructions',
  cwd: 'Working directory',
  codemode: 'Code mode tools',
  codemode_use: 'Code mode guidance',
  targets: 'Models and instances',
  ask: 'Ask guidance',
  'owner-planning': 'Todos and calendar',
  home: 'Home Assistant',
};

const sectionLabel = (name: string) => {
  const words = name.replaceAll(/[_-]+/gu, ' ');

  return SECTION_LABELS[name] ?? `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

const instructions = (view: ContextView) => {
  const system = getCurrentSystemMessage(view.messages);

  if (!system) return part('Instructions', []);

  const sections = Object.entries(system.sections ?? {}).flatMap(([name, text]) =>
    text ? [{ label: sectionLabel(name), tokens: tokensFor(text.length) }] : [],
  );

  return part('Instructions', [
    { label: 'Base prompt', tokens: tokensFor(textOf(system.content).length) },
    ...sections,
  ]);
};

const tools = (view: ContextView) =>
  part(
    'Tools',
    (getCurrentSystemMessage(view.messages)?.toolsAdded ?? []).map((tool: Tool) => ({
      label: tool.name,
      tokens: tokensFor(JSON.stringify(tool).length),
    })),
  );

type Conversation = {
  said: number;
  replies: number;
  thinking: number;
  calls: number;
  results: number;
};

// Each message also costs its role and a little framing, as the estimate counts it.
const tally = (totals: Conversation, message: Message) => {
  const framing = message.role.length + 8;

  if (message.role === 'user') totals.said += framing + textOf(message.content).length;
  else if (message.role === 'toolResult') {
    totals.results += framing + textOf(message.content).length;
  } else if (message.role === 'assistant') {
    totals.replies += framing;

    for (const block of message.content) {
      if (block.type === 'text') totals.replies += block.text.length;
      else if (block.type === 'thinking') totals.thinking += block.thinking.length;
      else if (block.type === 'toolCall') {
        totals.calls += block.name.length + JSON.stringify(block.arguments).length;
      }
    }
  }

  return totals;
};

const conversation = (view: ContextView) => {
  const totals = view.messages.reduce(tally, {
    said: 0,
    replies: 0,
    thinking: 0,
    calls: 0,
    results: 0,
  });

  return part('Conversation', [
    { label: 'Your messages', tokens: tokensFor(totals.said) },
    { label: 'Replies', tokens: tokensFor(totals.replies) },
    { label: 'Thinking', tokens: tokensFor(totals.thinking) },
    { label: 'Tool calls', tokens: tokensFor(totals.calls) },
    { label: 'Tool results', tokens: tokensFor(totals.results) },
  ]);
};

export const contextBurden = (view: ContextView): ContextBurden => {
  const parts = [instructions(view), tools(view), conversation(view)].filter(
    (item) => item.tokens > 0,
  );

  return { tokens: parts.reduce((sum, item) => sum + item.tokens, 0), parts };
};
