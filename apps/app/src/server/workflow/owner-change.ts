import { openQuestion } from '@visor/shared/agents/ask-question';
import type { Message } from '@visor/shared/chats/transcript';

import { parseJiraChange } from '~/server/jira/changes';
import type { JiraChange } from '~/server/jira/changes';
import type { Asks } from '~/server/vm-runs/asks';

export type MakeChange = (change: JiraChange) => Promise<string>;

export const openChange = (messages: readonly Message[]) => {
  const asked = openQuestion(messages);
  const at = messages.findIndex((message) => message.id === asked?.id);
  const call = messages[at];

  if (!asked?.command || !call) return undefined;

  const untouched = messages
    .slice(at + 1)
    .every(
      (message) =>
        message.shell ||
        message.role === 'system' ||
        (message.role === 'user' && message.source === 'agent') ||
        (message.toolCallId === call.toolCallId && !message.error),
    );

  return untouched ? asked.command : undefined;
};

export const makeChangeInVm =
  (asks: Pick<Asks, 'ticket'>): MakeChange =>
  async (change) => {
    if (change.kind !== 'move') {
      throw new Error('From a VM, Visor only moves its own ticket. Tell the owner what to change.');
    }

    const { key, to } = change;
    const { status } = await asks.ticket('move', { key, issue: key, to });

    return `${key} is now ${status}.`;
  };

const LONGEST_SHOWN = 120;

const named = (change: string) => {
  const [first = ''] = change.trim().split('\n');

  return first.length > LONGEST_SHOWN ? `${first.slice(0, LONGEST_SHOWN)}…` : first;
};

export const answerAside = async (change: string, allowed: boolean, make: MakeChange) => {
  const about = named(change);

  if (!allowed) return `(Visor didn't do this, because the owner didn't allow it: ${about})`;

  try {
    return `(The owner allowed this, and Visor did it once: ${about}\n${await make(parseJiraChange(change))})`;
  } catch (error) {
    return `(The owner allowed this, but Visor couldn't do it: ${about}\n${error instanceof Error ? error.message : String(error)})`;
  }
};
