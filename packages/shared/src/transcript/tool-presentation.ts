import * as z from 'zod/mini';

import { stageNameOf } from '../chats/ticket';
import type { TicketStage } from '../chats/ticket';
import type { Message } from '../chats/transcript';
import { withoutTerminalEscapes } from '../terminal/terminal-escapes';
import { callLabel, mcpToolParts, TOOL_NAMES, toolInfo } from '../tools/tool-catalog';
import { editStats, failureLine } from '../tools/tool-summary';
import { JsonObjectSchema, MAX_PARSE_LENGTH } from '../wire';
import { plainText } from './plain-text';
import { readableOutput } from './readable-output';
import {
  commandParts,
  inputFields,
  pathParts,
  splitCommand,
  splitDiagnostics,
} from './tool-details';
import type { SubjectParts } from './tool-details';

const parse = (text: string): unknown => {
  if (text.length > MAX_PARSE_LENGTH) {
    return text;
  }

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

// A summary only needs the start, so a long running output isn't scanned whole on every update.
const short = (text: string) => {
  const line = withoutTerminalEscapes(text.slice(0, 2000)).replaceAll(/\s+/g, ' ').trim();

  return line.length > 220 ? `${line.slice(0, 220)}…` : line;
};

export type CodeSource = { language: 'ansi' | 'javascript' } | { path: string };

const outputSource = (
  terminal: boolean,
  reading: boolean,
  path: string,
): CodeSource | undefined => {
  if (terminal) {
    return { language: 'ansi' };
  }

  return reading ? { path } : undefined;
};

type Fields = Record<string, unknown>;

export type FileEdit = { before: string; after: string };

const FieldsSchema = z.catch(JsonObjectSchema, () => ({}));

const EditsSchema = z.array(z.unknown());

const ChangeSchema = z.object({ before: z.string(), after: z.string() });

const editChanges = (fields: Fields): FileEdit[] => {
  const listed = z.safeParse(EditsSchema, fields.edits);

  return (listed.success ? listed.data : [fields]).flatMap((item) => {
    const edit = z.parse(FieldsSchema, item);

    const change = z.safeParse(ChangeSchema, {
      before: edit.oldText ?? edit.old_string,
      after: edit.newText ?? edit.new_string,
    });

    return change.success ? [change.data] : [];
  });
};

type InputCodeOptions = {
  name: string;
  fields: Fields;
  writing: boolean;
  path: string;
};

type InputCode = { label: string; text: string; source: CodeSource };

const inputCodeFor = ({ name, fields, writing, path }: InputCodeOptions): InputCode | undefined => {
  if (name === TOOL_NAMES.codemode && typeof fields.code === 'string') {
    return { label: 'Script', text: fields.code, source: { language: 'javascript' } };
  }

  if (writing && typeof fields.content === 'string') {
    return { label: 'Submitted changes', text: fields.content, source: { path } };
  }

  return undefined;
};

const toolNote = (name: string, fields: Fields, text: string, error: boolean) => {
  if (error) {
    return short(failureLine(text));
  }

  if (name !== TOOL_NAMES.stage || typeof fields.outcome !== 'string') {
    return '';
  }

  return `Reported outcome: ${fields.outcome}${typeof fields.summary === 'string' ? ` · ${short(plainText(fields.summary))}` : ''}`;
};

const SUBJECT_FIELDS = ['path', 'skill', 'url', 'command', 'stage', 'question', 'query', 'prompt'];

const STAGE_TOOLS: ReadonlySet<string> = new Set([TOOL_NAMES.stage]);

const toolSubject = (name: string, fields: Fields, stages: readonly TicketStage[]) => {
  const subject = SUBJECT_FIELDS.map((field) => fields[field]).find(
    (item) => typeof item === 'string',
  );

  if (typeof subject !== 'string') {
    return '';
  }

  return STAGE_TOOLS.has(name) && subject === fields.stage
    ? stageNameOf({ stages }, subject)
    : subject;
};

type SubjectKinds = { command: boolean; file: boolean; mcp: boolean };

const subjectParts = (subject: string, { command, file, mcp }: SubjectKinds): SubjectParts => {
  if (command) {
    return commandParts(subject);
  }

  if (file) {
    return pathParts(subject);
  }

  return mcp ? { lead: '', strong: subject, rest: '' } : { lead: '', strong: '', rest: subject };
};

const lineNumber = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;

type ToolRoles = { terminal: boolean; reading: boolean; writing: boolean; editing: boolean };

const toolRoles = (name: string, isSkill: boolean): ToolRoles => ({
  terminal: toolInfo(name)?.role === 'command',
  reading: toolInfo(name)?.role === 'read' && !isSkill,
  writing: toolInfo(name)?.role === 'write',
  editing: toolInfo(name)?.role === 'edit',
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

export type SkillDocument = { name: string; description: string; body: string };

export type ReadSkill = (text: string, path: string) => SkillDocument | undefined;

const readsSkill = (name: string, path: unknown) =>
  name === TOOL_NAMES.read && typeof path === 'string' && path.endsWith('SKILL.md');

export const toolPresentation = (
  name: string,
  args: string,
  output: string,
  error = false,
  edit?: Message['toolEdit'],
  readSkill?: ReadSkill,
  expanded = true,
  stages: readonly TicketStage[] = [],
) => {
  const input = parse(args);
  const fields = z.parse(FieldsSchema, input);
  const skillReader = readsSkill(name, fields.path) ? readSkill : undefined;
  const readable = expanded || error || skillReader ? readableOutput(output, name) : '';
  const skill = skillReader?.(readable, String(fields.path));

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

  const showsInput =
    terminal || reading || writing || editing || skill || name === TOOL_NAMES.codemode;

  return {
    label: callLabel(name, args) ?? mcp?.server ?? name.replaceAll('_', ' '),
    subject,
    subjectParts: subjectParts(subject, {
      command: Boolean(command),
      file: reading || writing || editing,
      mcp: Boolean(mcp),
    }),
    note: toolNote(name, fields, text, error),
    text,
    notices,
    source: outputSource(terminal, reading, path),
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

export type ToolPresentation = ReturnType<typeof toolPresentation>;
