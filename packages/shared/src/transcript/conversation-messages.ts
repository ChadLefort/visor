import { savedArtifact } from '../chats/artifacts';
import { stageNameOf } from '../chats/ticket';
import type { TicketStage } from '../chats/ticket';
import type { Message } from '../chats/transcript';
import { SAVED_IMAGE } from '../images/saved-image';
import { TOOL_NAMES } from '../tools/tool-catalog';
import { standsAlone, toolStaysWithReport } from './tool-batches';
import { callArguments, finishedAttachment } from './tool-details';

const assistantText = (message: Message | undefined) =>
  message?.role === 'assistant' && Boolean(message.text.trim());

// oxlint-disable-next-line visor/comments -- attachments can arrive before any reply text
// An artifact or voice note Visor made before saying anything shows under the reply that follows in
// the same turn. An inline page is part of what's being read, so it stays where it was made.
const placeAttachments = (messages: Message[]) => {
  const output: Message[] = [];
  const called = callArguments(messages);
  let held: Message[] = [];

  for (const message of messages) {
    if (
      finishedAttachment(message, called.get(message.toolCallId ?? '')) &&
      !savedArtifact(message.text)?.inline &&
      !assistantText(output.at(-1))
    ) {
      held.push(message);
      continue;
    }

    if (message.role === 'user') {
      output.push(...held);
      held = [];
    }

    output.push(message);

    if (assistantText(message)) {
      output.push(...held);
      held = [];
    }
  }

  return [...output, ...held];
};

const answers = (
  message: Message,
  called: ReturnType<typeof callArguments>,
  shows: typeof standsAlone,
) =>
  assistantText(message) ||
  (message.role === 'tool' &&
    !message.error &&
    shows(message, called.get(message.toolCallId ?? '')));

export const withEmptyTurnNotice = (activity: Message[], settled: boolean): Message[] => {
  if (!settled) {
    return activity;
  }

  const start = activity.findLastIndex((message) => message.role === 'user' && !message.shell);
  const asked = activity[start];

  if (!asked || asked.source) {
    return activity;
  }

  const called = callArguments(activity);
  const shows = asked.reportOnly ? toolStaysWithReport : standsAlone;

  if (activity.slice(start + 1).some((message) => answers(message, called, shows))) {
    return activity;
  }

  return [
    ...activity,
    {
      id: `${asked.id}:unanswered`,
      role: 'system',
      text: 'The model ended without writing a reply. Ask again.',
      error: true,
    },
  ];
};

const resultFields = ({ text, error, images, artifacts, toolEdit }: Message): Partial<Message> => ({
  text,
  toolPhase: 'result',
  error,
  ...(images ? { images } : {}),
  ...(artifacts ? { artifacts } : {}),
  ...(toolEdit ? { toolEdit } : {}),
});

const withoutImage = (text: string, path: string) => {
  const embed = `](${path})`;
  const pieces = text.split(embed);
  const rest = pieces.pop() ?? '';

  const kept = pieces.map((piece) => {
    const opens = piece.indexOf('![', piece.lastIndexOf(']') + 1);

    return opens < 0 ? piece + embed : piece.slice(0, opens);
  });

  return kept.join('') + rest;
};

// oxlint-disable-next-line visor/comments -- the iPhone app has the same rule
// A generated image already shows on its call, so a reply that embeds the same file would show it
// twice. One the chat couldn't carry has no copy on its call, so the reply's stays.
const withoutShownImages = (messages: Message[]) => {
  const shown = new Set(
    messages.flatMap((message) => {
      const path = message.images?.length ? SAVED_IMAGE.exec(message.text)?.[1] : undefined;

      return message.toolName === TOOL_NAMES.generate_image && path ? [path] : [];
    }),
  );

  if (!shown.size) {
    return messages;
  }

  return messages.flatMap((message) => {
    if (message.role !== 'assistant') {
      return [message];
    }

    const text = [...shown].reduce((left, path) => withoutImage(left, path), message.text);

    if (text === message.text) {
      return [message];
    }

    return text.trim() ? [{ ...message, text: text.trim() }] : [];
  });
};

export const withLiveShells = (
  messages: Message[],
  shells: Record<string, NonNullable<Message['shell']>> = {},
) =>
  messages.map((message) => {
    const live = shells[message.id];

    return live ? { ...message, shell: live } : message;
  });

export const conversationMessages = (messages: Message[]): Message[] => {
  const output: Message[] = [];
  const pending = new Map<string, number>();

  for (const message of messages) {
    const key = JSON.stringify([message.toolCallId, message.toolName]);

    const index =
      message.toolCallId && message.toolPhase === 'result' ? pending.get(key) : undefined;

    const call = index === undefined ? undefined : output[index];

    if (call && index !== undefined) {
      output[index] = { ...call, ...resultFields(message) };
      pending.delete(key);
      continue;
    }

    if (message.toolCallId && message.toolPhase === 'call') {
      pending.set(key, output.length);
    }

    output.push(message);
  }

  return placeAttachments(withoutShownImages(output));
};

export const stageContext = (message: Message, stages: readonly TicketStage[] = []) => {
  const { workflow } = message;

  if (message.role !== 'user' || message.source !== 'workflow' || !workflow) {
    return undefined;
  }

  const ticket = workflow.ticket;

  return {
    stage: stageNameOf({ stages }, workflow.stage),
    ticket: ticket ? `${ticket.key}: ${ticket.summary}` : 'Stage instructions',
    description: ticket?.description ?? '',
    raw: message.text,
  };
};
