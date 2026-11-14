import { getFiletypeFromFileName } from '@pierre/diffs';
import { isRecord, MAX_PARSE_LENGTH } from '@visor/shared/json-shape';
import { readSuggestedReplies } from '@visor/shared/suggested-replies';
import { ticketDescription } from '@visor/shared/ticket-description';
import { mcpToolParts, TOOL_NAMES, toolDisplayInfo } from '@visor/shared/tool-catalog';
import { type Message, stageNameOf, type TicketStage } from '@visor/shared/types';

import { plainText } from '@/web/shared/plain-text';

import { skillDocument, type Yaml } from './messages/skill-presentation';
import { standsAlone } from './tools/tool-batches';
import {
  commandParts,
  editStats,
  failureLine,
  finishedAttachment,
  inputFields,
  pathParts,
  splitCommand,
  splitDiagnostics,
  type SubjectParts,
} from './tools/tool-details';
import { readableOutput } from './tools/tool-output';

const parse = (text: string): unknown => {
  if (text.length > MAX_PARSE_LENGTH) return text;

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

// A summary only needs the start, so a long running output isn't scanned whole on every update.
const short = (text: string) => {
  const line = text
    .slice(0, 2_000)
    .replace(/\p{Control}\[[0-9;]*m/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

  return line.length > 220 ? `${line.slice(0, 220)}…` : line;
};

const codeLanguage = (terminal: boolean, reading: boolean, path: string) => {
  if (terminal) return 'ansi';

  return reading ? getFiletypeFromFileName(path) : undefined;
};

type Fields = Record<string, unknown>;

/** One replacement an edit call asked for: the text it found and what it wrote instead. */
export type FileEdit = { before: string; after: string };

const editChanges = (fields: Fields): FileEdit[] => {
  const edits = Array.isArray(fields.edits) ? fields.edits : [fields];

  return edits.flatMap((edit) => {
    if (!isRecord(edit)) return [];

    const before = edit.oldText ?? edit.old_string;
    const after = edit.newText ?? edit.new_string;

    return typeof before === 'string' && typeof after === 'string' ? [{ before, after }] : [];
  });
};

type InputCodeOptions = {
  name: string;
  fields: Fields;
  writing: boolean;
  path: string;
};

const inputCodeFor = ({ name, fields, writing, path }: InputCodeOptions) => {
  if (name === TOOL_NAMES.codemode && typeof fields.code === 'string')
    return { label: 'Script', text: fields.code, language: 'javascript' };

  if (writing && typeof fields.content === 'string')
    return {
      label: 'Submitted changes',
      text: fields.content,
      language: getFiletypeFromFileName(path) ?? 'text',
    };

  return undefined;
};

// A failure's own line, or what a stage reported; anything else stays quiet until it's opened.
const toolNote = (name: string, fields: Fields, text: string, error: boolean) => {
  if (error) return short(failureLine(text));

  if (name !== TOOL_NAMES.stage_report || typeof fields.outcome !== 'string') return '';

  return `Reported outcome: ${fields.outcome}${typeof fields.summary === 'string' ? ` · ${short(plainText(fields.summary))}` : ''}`;
};

const SUBJECT_FIELDS = ['path', 'skill', 'url', 'command', 'stage', 'question', 'query', 'prompt'];

// The tools that name a stage of the ticket by its id.
const STAGE_TOOLS: readonly string[] = [TOOL_NAMES.stage_report, TOOL_NAMES.return_to_stage];

const toolSubject = (name: string, fields: Fields, stages: readonly TicketStage[]) => {
  const subject = SUBJECT_FIELDS.map((field) => fields[field]).find(
    (item) => typeof item === 'string',
  );

  if (typeof subject !== 'string') return '';

  return STAGE_TOOLS.includes(name) && subject === fields.stage
    ? stageNameOf({ stages }, subject)
    : subject;
};

type SubjectKinds = { command: boolean; file: boolean; mcp: boolean };

const subjectParts = (subject: string, { command, file, mcp }: SubjectKinds): SubjectParts => {
  if (command) return commandParts(subject);

  if (file) return pathParts(subject);

  return mcp ? { lead: '', strong: subject, rest: '' } : { lead: '', strong: '', rest: subject };
};

const lineNumber = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;

type ToolRoles = { terminal: boolean; reading: boolean; writing: boolean; editing: boolean };

const toolRoles = (name: string, isSkill: boolean): ToolRoles => ({
  terminal: toolDisplayInfo(name)?.role === 'command',
  reading: toolDisplayInfo(name)?.role === 'read' && !isSkill,
  writing: toolDisplayInfo(name)?.role === 'write',
  editing: toolDisplayInfo(name)?.role === 'edit',
});

type FileViewOptions = {
  roles: ToolRoles;
  path: string;
  fields: Fields;
  edit: Message['toolEdit'];
  changes: FileEdit[];
  error: boolean;
};

const fileView = ({ roles, path, fields, edit, changes, error }: FileViewOptions) => {
  const offset = roles.reading ? lineNumber(fields.offset) : undefined;
  const onFile = roles.reading || roles.writing || roles.editing;

  return {
    // Lines count from the file's own start: a read from where it began.
    startLine: roles.reading ? (offset ?? 1) : undefined,
    file: onFile ? { path, line: edit?.line ?? offset } : undefined,
    edits: changes.length ? { path, changes, applied: !error, patch: edit?.patch } : undefined,
    stats: changes.length && !error ? editStats(changes) : undefined,
  };
};

const readsSkill = (name: string, path: unknown) =>
  name === TOOL_NAMES.read && typeof path === 'string' && path.endsWith('SKILL.md');

export const toolPresentation = (
  name: string,
  args: string,
  output: string,
  error = false,
  edit?: Message['toolEdit'],
  /** Reads a SKILL.md's front matter; without it the file shows as a plain read. */
  yaml?: Yaml,
  /** Folded, a call shows only its heading, which reads its output just for a failure or a skill. */
  expanded = true,
  /** The ticket's stages, which name the stage a stage tool's call is about. */
  stages: readonly TicketStage[] = [],
) => {
  const input = parse(args);
  const fields = isRecord(input) ? input : {};
  const skillYaml = readsSkill(name, fields.path) ? yaml : undefined;
  const readable = expanded || error || skillYaml ? readableOutput(output, name) : '';
  const skill = skillYaml && skillDocument(readable, skillYaml);

  const { text, notices } = splitDiagnostics(skill?.body ?? readable);
  const roles = toolRoles(name, Boolean(skill));
  const { terminal, reading, writing, editing } = roles;
  const mcp = mcpToolParts(name);

  const path =
    [fields.path, fields.file_path].find((item): item is string => typeof item === 'string') ?? '';

  const changes = editing ? editChanges(fields) : [];

  const command =
    terminal && typeof fields.command === 'string' ? splitCommand(fields.command) : undefined;

  const subject = short(
    skill?.name ?? mcp?.tool ?? command?.text ?? toolSubject(name, fields, stages),
  );

  // These show what they were asked in their own way, so only the rest list their input.
  const showsInput =
    terminal || reading || writing || editing || skill || name === TOOL_NAMES.codemode;

  return {
    label: toolDisplayInfo(name)?.label ?? mcp?.server ?? name.replace(/_/g, ' '),
    subject,
    subjectParts: subjectParts(subject, {
      command: Boolean(command),
      file: reading || writing || editing,
      mcp: Boolean(mcp),
    }),
    note: toolNote(name, fields, text, error),
    text,
    notices,
    language: codeLanguage(terminal, reading, path),
    command,
    fields: showsInput ? [] : inputFields(fields, subject),
    inputCode: inputCodeFor({ name, fields, writing, path }),
    ...fileView({ roles, path, fields, edit, changes, error }),
    skill: skill
      ? {
          name: skill.name,
          description: short(skill.description),
          path: typeof fields.path === 'string' ? fields.path : undefined,
        }
      : undefined,
  };
};

export type Question = {
  id: string;
  question: string;
  options: { label: string; description?: string }[];
};

/** The agent's last `ask_question`, while the owner has not answered it. */
export const openQuestion = (activity: Message[]): Question | undefined => {
  const message = activity.findLast(
    // A background subagent's report doesn't answer the owner's question.
    (item) =>
      (item.role === 'user' && item.source !== 'agent') ||
      (item.toolName === TOOL_NAMES.ask_question && !item.error),
  );

  if (message?.role !== 'tool') return;

  const input = parse(message.toolArguments ?? '');

  if (!isRecord(input) || typeof input.question !== 'string' || !Array.isArray(input.options))
    return;

  const options = input.options.flatMap((option) =>
    isRecord(option) && typeof option.label === 'string'
      ? [
          {
            label: option.label,
            ...(typeof option.description === 'string' ? { description: option.description } : {}),
          },
        ]
      : [],
  );

  return { id: message.id, question: input.question, options };
};

export type SuggestedReplies = { id: string; replies: string[]; question?: string };

/** The replies the agent offered at the end of its turn, until anyone sends another message. */
export const suggestedReplies = (activity: Message[]): SuggestedReplies | undefined => {
  // A background subagent's report starts a new turn too, so the old offer is stale.
  const message = activity.findLast(
    (item) => item.role === 'user' || (item.toolName === TOOL_NAMES.suggest_replies && !item.error),
  );

  if (message?.role !== 'tool') return;

  const offer = readSuggestedReplies(parse(message.toolArguments ?? ''));

  return offer && { id: message.id, ...offer };
};

const assistantText = (message: Message | undefined) =>
  message?.role === 'assistant' && Boolean(message.text.trim());

// An artifact or voice note Visor made before saying anything shows under the reply that follows in
// the same turn.
const placeAttachments = (messages: Message[]) => {
  const output: Message[] = [];
  let held: Message[] = [];

  for (const message of messages) {
    if (finishedAttachment(message) && !assistantText(output.at(-1))) {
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

// What the owner reads as an answer: text, or a call meant to be seen, like a question or a report.
const answers = (message: Message) =>
  assistantText(message) || (message.role === 'tool' && !message.error && standsAlone(message));

/**
 * A notice under the owner's latest message once the turn it started ended, or was stopped, with
 * nothing written back. Thinking never shows, and suggested replies alone aren't an answer.
 */
export const withEmptyTurnNotice = (activity: Message[], settled: boolean): Message[] => {
  if (!settled) return activity;

  const start = activity.findLastIndex((message) => message.role === 'user' && !message.shell);
  const asked = activity[start];

  // Stage instructions and subagent reports aren't the owner asking.
  if (!asked || asked.source || activity.slice(start + 1).some(answers)) return activity;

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

const resultFields = ({ text, error, images, toolEdit }: Message): Partial<Message> => ({
  text,
  toolPhase: 'result',
  error,
  ...(images ? { images } : {}),
  ...(toolEdit ? { toolEdit } : {}),
});

const SAVED_IMAGE = /Saved the image to (.+?\.(?:png|jpg|webp))\./;
const MARKDOWN_IMAGE = /!\[[^\]]*\]\(([^)\s]+)\)/g;

// A generated image already shows on its call, so a reply that embeds the same file would show it
// twice. One the chat couldn't carry has no copy on its call, so the reply's stays.
const withoutShownImages = (messages: Message[]) => {
  const shown = new Set(
    messages.flatMap((message) => {
      const path = message.images?.length ? SAVED_IMAGE.exec(message.text)?.[1] : undefined;

      return message.toolName === TOOL_NAMES.generate_image && path ? [path] : [];
    }),
  );

  if (!shown.size) return messages;

  return messages.flatMap((message) => {
    if (message.role !== 'assistant') return [message];

    const text = message.text.replace(MARKDOWN_IMAGE, (embed, path: string) =>
      shown.has(path) ? '' : embed,
    );

    if (text === message.text) return [message];

    return text.trim() ? [{ ...message, text: text.trim() }] : [];
  });
};

/** Running shell commands with their output so far, which streams beside the messages. */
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

    if (message.toolCallId && message.toolPhase === 'call') pending.set(key, output.length);

    output.push(message);
  }

  return placeAttachments(withoutShownImages(output));
};

/**
 * What a stage instruction card shows: its stage, named as the ticket's `stages` name it, the
 * ticket and its description.
 */
export const stageContext = (message: Message, stages: readonly TicketStage[] = []) => {
  if (message.role !== 'user' || message.source !== 'workflow') return undefined;

  const { workflow } = message;

  // Stored conversations from before workflow metadata still need their stage labels.
  if (!workflow) {
    const kickoff = /^You are working on (?:Jira ticket|the local task) (\S+): ([^\n]+)/.exec(
      message.text,
    );

    const stage = [...message.text.matchAll(/^## Stage: ([a-z][a-z0-9-]*)$/gm)].at(-1)?.[1];

    const description = message.text.match(
      /### Description\n\n([\s\S]*?)\n\n(?:The work moves|This task has no repository|## Stage)/,
    );

    return {
      // Before the metadata, the stage is one of the ticket's own, or none.
      stage:
        stages.some((each) => each.id === stage) && stage
          ? stageNameOf({ stages }, stage)
          : 'workflow',
      ticket: kickoff ? `${kickoff[1]}: ${kickoff[2]}` : 'Stage instructions',
      description: description ? ticketDescription(description[1]).text : '',
      raw: message.text,
    };
  }

  const ticket = workflow.ticket;

  return {
    stage: stageNameOf({ stages }, workflow.stage),
    ticket: ticket ? `${ticket.key}: ${ticket.summary}` : 'Stage instructions',
    description: ticket?.description ?? '',
    raw: message.text,
  };
};
