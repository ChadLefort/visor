import { JIRA_KEY } from '@visor/shared/jira-panel';
import { isRecord, MAX_PARSE_LENGTH } from '@visor/shared/json-shape';
import { adfMarkdown } from '@visor/shared/ticket-description';
import { toolDisplayInfo } from '@visor/shared/tool-catalog';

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

const structured = (value: unknown) => {
  if (Array.isArray(value)) {
    return `Structured output recorded (${value.length} entries). ${inspect}`;
  }

  if (!isRecord(value)) return `Structured output recorded. ${inspect}`;

  const keys = Object.keys(value);

  const names = keys
    .slice(0, 6)
    .map((key) => (key.length > 32 ? `${key.slice(0, 32)}…` : key))
    .join(', ');

  return `Structured output recorded (${keys.length} fields${names ? `: ${names}` : ''}). ${inspect}`;
};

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

  if (typeof decoded.value === 'object' && decoded.value !== null) {
    return descriptionText(decoded.value, depth + 1);
  }

  return value;
};

const ticketText = (issue: Record<string, unknown>) => {
  if (typeof issue.key !== 'string' || !JIRA_KEY.test(issue.key)) return undefined;

  const fields = isRecord(issue.fields) ? issue.fields : issue;

  if (typeof fields.summary !== 'string') return undefined;

  const status =
    typeof fields.status === 'string'
      ? fields.status
      : isRecord(fields.status) && typeof fields.status.name === 'string'
        ? fields.status.name
        : '';

  const kind = fields.type ?? fields.issuetype;

  const type =
    typeof kind === 'string'
      ? kind
      : isRecord(kind) && typeof kind.name === 'string'
        ? kind.name
        : '';

  return [
    `${issue.key}: ${fields.summary}`,
    [status ? `Status: ${status}` : '', type ? `Type: ${type}` : ''].filter(Boolean).join(' · '),
    descriptionText(fields.description),
  ]
    .filter(Boolean)
    .join('\n\n');
};

const blockText = (block: unknown, toolName: string, depth: number) =>
  isRecord(block) && block.type === 'text' && typeof block.text === 'string'
    ? formatOutput(block.text, toolName, depth + 1)
    : `[${isRecord(block) ? String(block.type).slice(0, 40) : 'Unknown'} content not previewed]`;

const blocksText = (value: unknown[], toolName: string, depth: number) =>
  value.length > 0 &&
  value.every((block: unknown) => isRecord(block) && typeof block.type === 'string')
    ? value.map((block: unknown) => blockText(block, toolName, depth)).join('\n\n')
    : structured(value);

const errorMessage = (value: Record<string, unknown>) => {
  if (typeof value.error === 'string') return value.error;

  return isRecord(value.error) && typeof value.error.message === 'string'
    ? value.error.message
    : '';
};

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

  if (isRecord(value)) return recordText(value, toolName, depth);

  return raw;
};

export const readableOutput = (raw: string, toolName = '') => formatOutput(raw, toolName, 0);
