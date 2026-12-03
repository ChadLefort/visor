import { JIRA_KEY } from '@visor/shared/jira/jira-panel';
import { adfMarkdown } from '@visor/shared/jira/ticket-description';
import { toolDisplayInfo } from '@visor/shared/tools/tool-catalog';
import { JsonObjectSchema, MAX_PARSE_LENGTH } from '@visor/shared/wire';
import * as z from 'zod/mini';

const inspect = 'Only a readable preview is shown.';

const startsStructured = (text: string) =>
  /^\s*(?:\{|\[\s*(?:[[\]{"\d-]|true\b|false\b|null\b))/.test(text);

const serialized = (value: unknown) => {
  try {
    return JSON.stringify(value);
  } catch {
    return undefined;
  }
};

const parsed = (text: string): { value: unknown } | undefined => {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return undefined;
  }
};

const structured = (value: unknown[] | Record<string, unknown>) => {
  if (Array.isArray(value)) {
    return `Structured output recorded (${value.length} entries). ${inspect}`;
  }

  const keys = Object.keys(value);

  const names = keys
    .slice(0, 6)
    .map((key) => (key.length > 32 ? `${key.slice(0, 32)}…` : key))
    .join(', ');

  return `Structured output recorded (${keys.length} fields${names ? `: ${names}` : ''}). ${inspect}`;
};

const StructuredSchema = z.union([JsonObjectSchema, z.array(z.unknown())]);

const descriptionText = (value: unknown, depth = 0): string => {
  if (value === undefined || value === null) return '';

  if (depth > 8) return `Ticket description exceeds the presentation depth limit. ${inspect}`;

  if (typeof value !== 'string') {
    return adfMarkdown(value) ?? `Structured ticket description recorded. ${inspect}`;
  }

  if (value.length > MAX_PARSE_LENGTH) {
    return `Ticket description is too large to preview. ${inspect}`;
  }

  const decoded = parsed(value);

  if (!decoded) {
    return startsStructured(value)
      ? `Structured ticket description could not be decoded. ${inspect}`
      : value;
  }

  if (typeof decoded.value === 'string' && decoded.value !== value) {
    return descriptionText(decoded.value, depth + 1);
  }

  if (z.safeParse(StructuredSchema, decoded.value).success) {
    return descriptionText(decoded.value, depth + 1);
  }

  return value;
};

const NameSchema = z.catch(
  z.union([
    z.string(),
    z.pipe(
      z.object({ name: z.string() }),
      z.transform(({ name }) => name),
    ),
  ]),
  '',
);

const TicketSchema = z.object({
  key: z.string().check(z.regex(JIRA_KEY)),
  fields: z.optional(z.unknown()),
});

const TicketFieldsSchema = z.object({
  summary: z.string(),
  status: NameSchema,
  type: z.optional(z.unknown()),
  issuetype: z.optional(z.unknown()),
  description: z.optional(z.unknown()),
});

const ticketText = (issue: Record<string, unknown>) => {
  const ticket = z.safeParse(TicketSchema, issue);

  if (!ticket.success) return undefined;

  const nested = z.safeParse(JsonObjectSchema, ticket.data.fields);
  const read = z.safeParse(TicketFieldsSchema, nested.success ? nested.data : issue);

  if (!read.success) return undefined;

  const { summary, status, description } = read.data;
  const type = z.parse(NameSchema, read.data.type ?? read.data.issuetype);

  return [
    `${ticket.data.key}: ${summary}`,
    [status ? `Status: ${status}` : '', type ? `Type: ${type}` : ''].filter(Boolean).join(' · '),
    descriptionText(description),
  ]
    .filter(Boolean)
    .join('\n\n');
};

const BlockSchema = z.object({
  type: z.string(),
  text: z.catch(z.optional(z.string()), undefined),
});

const blockText = (block: z.infer<typeof BlockSchema>, toolName: string, depth: number) =>
  block.type === 'text' && block.text !== undefined
    ? formatOutput(block.text, toolName, depth + 1)
    : `[${block.type.slice(0, 40)} content not previewed]`;

const blocksText = (value: unknown[], toolName: string, depth: number) =>
  value.length > 0 && value.every((block) => z.safeParse(BlockSchema, block).success)
    ? value.map((block) => blockText(z.parse(BlockSchema, block), toolName, depth)).join('\n\n')
    : structured(value);

const ErrorMessageSchema = z.catch(
  z.union([
    z.string(),
    z.pipe(
      z.object({ message: z.string() }),
      z.transform(({ message }) => message),
    ),
  ]),
  '',
);

const errorMessage = (value: Record<string, unknown>) => z.parse(ErrorMessageSchema, value.error);

const payloadText = (payload: unknown, toolName: string, depth: number) => {
  if (payload === undefined) return '';

  return formatOutput(
    typeof payload === 'string'
      ? payload
      : (serialized(payload) ?? `Tool output is too deeply nested to preview. ${inspect}`),
    toolName,
    depth + 1,
  );
};

const recordText = (value: Record<string, unknown>, toolName: string, depth: number) => {
  if (toolDisplayInfo(toolName)?.role === 'read' && typeof value.text === 'string') {
    return value.text;
  }

  const ticket = ticketText(value);
  const payload = value.content ?? value.output ?? value.result;
  const status = typeof value.status === 'string' ? `Status: ${value.status}` : '';
  const error = errorMessage(value);

  if (ticket !== undefined) return ticket;

  if (payload !== undefined || status || error) {
    return [
      status,
      error ? formatOutput(error, '', depth + 1) : '',
      payloadText(payload, toolName, depth),
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  if (typeof value.summary === 'string') {
    return [
      typeof value.outcome === 'string' ? `Reported outcome: ${value.outcome}` : '',
      formatOutput(value.summary, '', depth + 1),
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  return structured(value);
};

const formatOutput = (raw: string, toolName: string, depth: number): string => {
  if (raw.length > MAX_PARSE_LENGTH) return `Tool output is too large to preview. ${inspect}`;

  if (depth > 8) return `Tool output exceeds the presentation depth limit. ${inspect}`;

  const result = parsed(raw);
  const value = result?.value;

  if (!result) {
    return startsStructured(raw)
      ? `Structured output is incomplete or could not be decoded. ${inspect}`
      : raw;
  }

  if (typeof value === 'string') return formatOutput(value, toolName, depth + 1);

  if (Array.isArray(value)) return blocksText(value, toolName, depth);

  const record = z.safeParse(JsonObjectSchema, value);

  return record.success ? recordText(record.data, toolName, depth) : raw;
};

export const readableOutput = (raw: string, toolName = '') => formatOutput(raw, toolName, 0);
