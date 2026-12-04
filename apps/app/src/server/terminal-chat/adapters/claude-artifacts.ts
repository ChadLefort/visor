import {
  CLAUDE_ARTIFACT_ID_SOURCE,
  CLAUDE_ARTIFACT_ORIGIN,
  ClaudeArtifactSchema,
  claudeArtifactUrl,
} from '@visor/shared/chats/artifacts';
import type { ClaudeArtifact } from '@visor/shared/chats/artifacts';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import { toolOutputText } from '@visor/shared/tools/tool-output';
import type { Message } from '@visor/shared/types';
import { JsonObjectSchema, MAX_PARSE_LENGTH } from '@visor/shared/wire';

import { trimTitle } from '../normalize';

type DetectedArtifact = { id: string; title?: string };

type JsonDetection = DetectedArtifact & { bare?: boolean };

const DEFAULT_CLAUDE_ARTIFACT_TITLE = 'Claude artifact';
const ARTIFACT_MARKER = 'claude.ai/artifact/';
const ORIGIN_PATTERN = CLAUDE_ARTIFACT_ORIGIN.replaceAll('.', String.raw`\.`);

const IGNORED_ARTIFACT_TOOLS = new Set<string>([
  TOOL_NAMES.read,
  TOOL_NAMES.grep,
  TOOL_NAMES.find_files,
  TOOL_NAMES.web_fetch,
  TOOL_NAMES.web_search,
]);

const BARE_ARTIFACT_URL = new RegExp(
  `^${ORIGIN_PATTERN}/artifact/(${CLAUDE_ARTIFACT_ID_SOURCE})/?(?:[?#]\\S*)?$`,
);

const ARTIFACT_LINK = new RegExp(
  `(?<![A-Za-z0-9])${ORIGIN_PATTERN}/artifact/(${CLAUDE_ARTIFACT_ID_SOURCE})/?(?=$|[\\s"'\`<>\\)\\]},.;:!?#\\\\])`,
  'g',
);

const MARKDOWN_LINK = new RegExp(
  `\\[([^\\]\\n]+)\\]\\(\\s*${ORIGIN_PATTERN}/artifact/(${CLAUDE_ARTIFACT_ID_SOURCE})/?(?:[?#][^)\\s]*)?\\s*\\)`,
  'g',
);

const TITLE_BEFORE_URL = /["“']([^"”'\n]+)["”']\s*(?:(?:[:—–-]|\bto|\bat)\s+|\(\s*)$/i;

const ARTIFACT_QUOTED_TITLE = /\bartifact\s+["“']([^"”'\n]+)["”']/i;

const INLINE_TITLE_FIELD = /\btitle\s*:\s*(?:["']([^"'\n]+)["']|([^,}\n]+))/i;

const STANDALONE_TITLE_LINE =
  /^\s*(?:[-*]\s*)?(?:\*\*|["'])?title(?:\*\*|["'])?\s*:\s*(?:\*\*\s*)?(.+?)\s*,?\s*$/i;

const MAX_JSON_DEPTH = 12;

const cleanTitle = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;

  const stripped = Bun.stripANSI(value).trim();

  if (!stripped || /^https?:\/\//i.test(stripped)) return undefined;

  return trimTitle(stripped);
};

const bareArtifactId = (value: unknown): string | undefined =>
  typeof value === 'string' ? BARE_ARTIFACT_URL.exec(Bun.stripANSI(value).trim())?.[1] : undefined;

const unquote = (raw: string) => {
  const trimmed = raw.trim().replace(/,$/, '').trim();
  const wrapped = /^(["'])([\s\S]+)\1$|^“([\s\S]+)”$/.exec(trimmed);

  return wrapped?.[2] ?? wrapped?.[3] ?? trimmed;
};

const tryParseJson = (raw: string): unknown => {
  const trimmed = raw.trim();

  if (trimmed.length > MAX_PARSE_LENGTH || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) {
    return undefined;
  }

  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
};

const parseTrailingJson = (line: string): unknown => {
  const brace = line.indexOf('{');

  if (brace === -1) return undefined;

  return tryParseJson(line.slice(brace));
};

const stripBare = ({ id, title }: JsonDetection): DetectedArtifact => ({
  id,
  ...(title ? { title } : {}),
});

const mergeDetections = (items: readonly DetectedArtifact[]): DetectedArtifact[] => {
  const byId = new Map<string, DetectedArtifact>();

  for (const item of items) {
    const title = item.title ?? byId.get(item.id)?.title;

    byId.set(item.id, { id: item.id, ...(title ? { title } : {}) });
  }

  return [...byId.values()];
};

const extractFromJson = (value: unknown, depth = MAX_JSON_DEPTH): JsonDetection[] => {
  if (depth <= 0 || value === null || value === undefined) return [];

  if (typeof value === 'string') {
    if (!value.includes(ARTIFACT_MARKER)) return [];

    const bareId = bareArtifactId(value);

    if (bareId) return [{ id: bareId, bare: true }];

    const nested = tryParseJson(value);

    return nested !== undefined
      ? extractFromJson(nested, depth - 1).map(stripBare)
      : extractFromText(value);
  }

  if (Array.isArray(value)) {
    return value.flatMap((entry) => extractFromJson(entry, depth - 1));
  }

  if (typeof value !== 'object') return [];

  const record = JsonObjectSchema.safeParse(value).data;

  if (!record) return [];

  const ownTitle = cleanTitle(record.title);

  const entries = Object.values(record).map((field) => ({
    direct: bareArtifactId(field) !== undefined,
    found: extractFromJson(field, depth - 1),
  }));

  const all = entries.flatMap(({ found }) => found);

  if (!ownTitle || all.length === 0) return all;

  const singleId = new Set(all.map(({ id }) => id)).size === 1;

  return entries.flatMap(({ direct, found }) =>
    found.map(({ id, title, bare }) =>
      stripBare({ id, title: title ?? (bare && (direct || singleId) ? ownTitle : undefined) }),
    ),
  );
};

const lineTitle = (line: string, matchIndex: number, totalOnLine: number): string | undefined => {
  const before = line.slice(0, matchIndex);
  const adjacent = TITLE_BEFORE_URL.exec(before)?.[1];

  if (adjacent) return cleanTitle(adjacent);

  if (totalOnLine > 1) return undefined;

  const quoted = ARTIFACT_QUOTED_TITLE.exec(line)?.[1];

  if (quoted) return cleanTitle(quoted);

  const inline = INLINE_TITLE_FIELD.exec(line);
  const inlineValue = inline?.[1] ?? inline?.[2];

  return inlineValue ? cleanTitle(unquote(inlineValue)) : undefined;
};

const adjacentLineTitle = (lines: readonly string[], index: number): string | undefined => {
  for (const offset of [-1, 1]) {
    const neighbor = lines[index + offset];

    if (!neighbor || neighbor.includes(ARTIFACT_MARKER)) continue;

    const match = STANDALONE_TITLE_LINE.exec(neighbor)?.[1];
    const title = match ? cleanTitle(unquote(match)) : undefined;

    if (title) return title;
  }

  return undefined;
};

const extractFromLine = (lines: readonly string[], index: number): DetectedArtifact[] => {
  const line = lines[index] ?? '';

  if (!line.includes(ARTIFACT_MARKER)) return [];

  const json = tryParseJson(line) ?? parseTrailingJson(line);

  if (json !== undefined) {
    const fromJson = extractFromJson(json).map(stripBare);

    if (fromJson.length > 0) return fromJson;
  }

  const markdownTitles = new Map<string, string>();

  for (const match of line.matchAll(MARKDOWN_LINK)) {
    const id = match[2];
    const title = cleanTitle(match[1]);

    if (id && title) markdownTitles.set(id, title);
  }

  const links = [...line.matchAll(ARTIFACT_LINK)];

  return links.flatMap((match) => {
    const id = match[1];

    if (!id) return [];

    const title =
      markdownTitles.get(id) ??
      lineTitle(line, match.index ?? 0, links.length) ??
      (links.length === 1 ? adjacentLineTitle(lines, index) : undefined);

    return [{ id, ...(title ? { title } : {}) }];
  });
};

const extractLines = (text: string): DetectedArtifact[] => {
  if (!text.includes(ARTIFACT_MARKER)) return [];

  const lines = text.split('\n');

  return lines.flatMap((_, index) => extractFromLine(lines, index));
};

const extractJsonSpan = (plain: string): DetectedArtifact[] | undefined => {
  const start = plain.indexOf('{');
  const end = plain.lastIndexOf('}');

  if (start === -1 || end <= start) return undefined;

  const parsed = tryParseJson(plain.slice(start, end + 1));

  if (parsed === undefined) return undefined;

  const inside = extractFromJson(parsed).map(stripBare);

  if (inside.length === 0) return undefined;

  return [...extractLines(plain.slice(0, start)), ...inside, ...extractLines(plain.slice(end + 1))];
};

const extractFromText = (raw: string): DetectedArtifact[] => {
  if (!raw.includes(ARTIFACT_MARKER)) return [];

  const plain = Bun.stripANSI(raw);
  const whole = tryParseJson(plain);

  if (whole !== undefined) {
    const fromJson = extractFromJson(whole).map(stripBare);

    if (fromJson.length > 0) return fromJson;
  }

  return extractJsonSpan(plain) ?? extractLines(plain);
};

const argsTitle = (callArgs: unknown): string | undefined =>
  cleanTitle(JsonObjectSchema.safeParse(callArgs).data?.title);

export const extractClaudeArtifacts = (output: string, callArgs?: unknown): DetectedArtifact[] => {
  const merged = mergeDetections(extractFromText(output));

  if (merged.length === 1 && merged[0] && !merged[0].title) {
    const fallback = argsTitle(callArgs);

    if (fallback) return [{ id: merged[0].id, title: fallback }];
  }

  return merged;
};

export const attachClaudeArtifacts = (
  messages: Message[],
): { messages: Message[]; artifacts: ClaudeArtifact[] } => {
  const callArgsById = new Map<string, string>();
  const latest = new Map<string, DetectedArtifact>();
  const byMessage = new Map<string, string[]>();

  for (const message of messages) {
    if (message.role !== 'tool') continue;

    if (message.toolPhase === 'call' && message.toolCallId && message.toolArguments) {
      callArgsById.set(message.toolCallId, message.toolArguments);
      continue;
    }

    if (
      message.toolPhase !== 'result' ||
      message.error ||
      IGNORED_ARTIFACT_TOOLS.has(message.toolName ?? '')
    ) {
      continue;
    }

    const rawArgs = message.toolCallId ? callArgsById.get(message.toolCallId) : undefined;

    const found = extractClaudeArtifacts(
      toolOutputText(message.text),
      rawArgs ? tryParseJson(rawArgs) : undefined,
    );

    if (found.length === 0) continue;

    for (const item of found) {
      const title = item.title ?? latest.get(item.id)?.title;

      latest.set(item.id, { id: item.id, ...(title ? { title } : {}) });
    }

    byMessage.set(
      message.id,
      found.map(({ id }) => id),
    );
  }

  if (latest.size === 0) return { messages, artifacts: [] };

  const resolved = new Map<string, ClaudeArtifact>();

  for (const entry of latest.values()) {
    const parsed = ClaudeArtifactSchema.safeParse({
      id: entry.id,
      title: entry.title ?? DEFAULT_CLAUDE_ARTIFACT_TITLE,
      url: claudeArtifactUrl(entry.id),
    });

    if (parsed.success) resolved.set(entry.id, parsed.data);
  }

  if (resolved.size === 0) return { messages, artifacts: [] };

  const attached = messages.map((message) => {
    const ids = byMessage.get(message.id);

    if (!ids) return message;

    const artifacts = ids
      .map((id) => resolved.get(id))
      .filter((item): item is ClaudeArtifact => item !== undefined);

    return artifacts.length > 0 ? { ...message, artifacts } : message;
  });

  return { messages: attached, artifacts: [...resolved.values()] };
};
