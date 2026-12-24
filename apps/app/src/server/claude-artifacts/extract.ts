import {
  CLAUDE_ARTIFACT_ORIGIN,
  CLAUDE_ARTIFACT_PATH_SOURCE,
  ClaudeArtifactSchema,
  claudeArtifactUrl,
} from '@visor/shared/chats/artifacts';
import type { ClaudeArtifact } from '@visor/shared/chats/artifacts';
import type { Message } from '@visor/shared/chats/transcript';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import { toolOutputText } from '@visor/shared/tools/tool-output';
import { JsonObjectSchema, MAX_PARSE_LENGTH } from '@visor/shared/wire';

export type DetectedClaudeArtifact = { id: string; url: string; title?: string };

type JsonDetection = DetectedClaudeArtifact & { bare?: boolean };

export const DEFAULT_CLAUDE_ARTIFACT_TITLE = 'Claude artifact';

const ORIGIN_PATTERN = CLAUDE_ARTIFACT_ORIGIN.replaceAll('.', String.raw`\.`);

const IGNORED_ARTIFACT_TOOLS = new Set<string>([
  TOOL_NAMES.read,
  TOOL_NAMES.grep,
  TOOL_NAMES.find_files,
  TOOL_NAMES.web_fetch,
  TOOL_NAMES.web_search,
]);

const BARE_ARTIFACT_URL = new RegExp(
  `^${ORIGIN_PATTERN}${CLAUDE_ARTIFACT_PATH_SOURCE}/?(?:[?#]\\S*)?$`,
);

const ARTIFACT_LINK = new RegExp(
  `(?<![A-Za-z0-9])${ORIGIN_PATTERN}${CLAUDE_ARTIFACT_PATH_SOURCE}/?(?=$|[\\s"'\`<>\\)\\]},.;:!?#\\\\])`,
  'g',
);

const MARKDOWN_LINK = new RegExp(
  `\\[([^\\]\\n]+)\\]\\(\\s*${ORIGIN_PATTERN}${CLAUDE_ARTIFACT_PATH_SOURCE}/?(?:[?#][^)\\s]*)?\\s*\\)`,
  'g',
);

const TITLE_BEFORE_URL = /["“']([^"”'\n]+)["”']\s*(?:(?:[:—–-]|\bto|\bat)\s+|\(\s*)$/i;

const ARTIFACT_QUOTED_TITLE = /\bartifact\s+["“']([^"”'\n]+)["”']/i;

const INLINE_TITLE_FIELD = /\btitle\s*:\s*(?:["']([^"'\n]+)["']|([^,}\n]+))/i;

const STANDALONE_TITLE_LINE =
  /^\s*(?:[-*]\s*)?(?:\*\*|["'])?title(?:\*\*|["'])?\s*:\s*(?:\*\*\s*)?(.+?)\s*,?\s*$/i;

const MAX_JSON_DEPTH = 12;

const ARTIFACT_PREFIX = claudeArtifactUrl('');
const CODE_ARTIFACT_PREFIX = claudeArtifactUrl('', 'code');

const hasArtifactMarker = (value: string) =>
  value.includes(ARTIFACT_PREFIX) || value.includes(CODE_ARTIFACT_PREFIX);

const canonicalUrl = (matched: string, id: string) =>
  claudeArtifactUrl(id, matched.startsWith(CODE_ARTIFACT_PREFIX) ? 'code' : 'artifact');

const cleanTitle = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;

  const line = Bun.stripANSI(value).trim().split('\n')[0]?.trim();

  if (!line || /^https?:\/\//i.test(line)) return undefined;

  return line.length > 100 ? `${line.slice(0, 99)}…` : line;
};

const bareArtifact = (value: unknown): { id: string; url: string } | undefined => {
  if (typeof value !== 'string') return undefined;

  const match = BARE_ARTIFACT_URL.exec(Bun.stripANSI(value).trim());
  const id = match?.[1];

  return id ? { id, url: canonicalUrl(match[0], id) } : undefined;
};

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

  return brace === -1 ? undefined : tryParseJson(line.slice(brace));
};

const stripBare = ({ id, url, title }: JsonDetection): DetectedClaudeArtifact => ({
  id,
  url,
  ...(title ? { title } : {}),
});

const mergeDetections = (items: readonly DetectedClaudeArtifact[]): DetectedClaudeArtifact[] => {
  const byId = new Map<string, DetectedClaudeArtifact>();

  for (const item of items) {
    const title = item.title ?? byId.get(item.id)?.title;

    byId.set(item.id, { id: item.id, url: item.url, ...(title ? { title } : {}) });
  }

  return [...byId.values()];
};

const extractFromJson = (value: unknown, depth = MAX_JSON_DEPTH): JsonDetection[] => {
  if (depth <= 0 || value === null || value === undefined) return [];

  if (typeof value === 'string') {
    if (!hasArtifactMarker(value)) return [];

    const bare = bareArtifact(value);

    if (bare) return [{ ...bare, bare: true }];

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
    direct: bareArtifact(field) !== undefined,
    found: extractFromJson(field, depth - 1),
  }));

  const all = entries.flatMap(({ found }) => found);

  if (!ownTitle || all.length === 0) return all;

  const singleId = new Set(all.map(({ id }) => id)).size === 1;

  return entries.flatMap(({ direct, found }) =>
    found.map(({ id, url, title, bare }) =>
      stripBare({
        id,
        url,
        title: title ?? (bare && (direct || singleId) ? ownTitle : undefined),
      }),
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

    if (!neighbor || hasArtifactMarker(neighbor)) continue;

    const match = STANDALONE_TITLE_LINE.exec(neighbor)?.[1];
    const title = match ? cleanTitle(unquote(match)) : undefined;

    if (title) return title;
  }

  return undefined;
};

const extractFromLine = (lines: readonly string[], index: number): DetectedClaudeArtifact[] => {
  const line = lines[index] ?? '';

  if (!hasArtifactMarker(line)) return [];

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

    return [{ id, url: canonicalUrl(match[0], id), ...(title ? { title } : {}) }];
  });
};

const extractLines = (text: string): DetectedClaudeArtifact[] => {
  if (!hasArtifactMarker(text)) return [];

  const lines = text.split('\n');

  return lines.flatMap((_, index) => extractFromLine(lines, index));
};

const extractJsonSpan = (plain: string): DetectedClaudeArtifact[] | undefined => {
  const start = plain.indexOf('{');
  const end = plain.lastIndexOf('}');

  if (start === -1 || end <= start) return undefined;

  const parsed = tryParseJson(plain.slice(start, end + 1));

  if (parsed === undefined) return undefined;

  const inside = extractFromJson(parsed).map(stripBare);

  if (inside.length === 0) return undefined;

  return [...extractLines(plain.slice(0, start)), ...inside, ...extractLines(plain.slice(end + 1))];
};

const extractFromText = (raw: string): DetectedClaudeArtifact[] => {
  if (!hasArtifactMarker(raw)) return [];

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

export const extractClaudeArtifacts = (
  output: string,
  callArgs?: unknown,
): DetectedClaudeArtifact[] => {
  const merged = mergeDetections(extractFromText(output));

  if (merged.length === 1 && merged[0] && !merged[0].title) {
    const fallback = argsTitle(callArgs);

    if (fallback) return [{ id: merged[0].id, url: merged[0].url, title: fallback }];
  }

  return merged;
};

const resolveArtifact = (
  entry: DetectedClaudeArtifact,
  knownById: ReadonlyMap<string, ClaudeArtifact>,
) =>
  knownById.get(entry.id) ??
  ClaudeArtifactSchema.safeParse({
    id: entry.id,
    title: entry.title ?? DEFAULT_CLAUDE_ARTIFACT_TITLE,
    url: entry.url,
  }).data;

export const linkedInReplies = (messages: readonly Message[]) =>
  new Set(
    messages
      .filter((message) => message.role === 'assistant')
      .flatMap((message) => extractFromText(message.text).map(({ id }) => id)),
  );

const detectedInTools = (messages: readonly Message[], only?: ReadonlySet<string>) => {
  const callArgsById = new Map<string, string>();
  const latest = new Map<string, DetectedClaudeArtifact>();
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
      !hasArtifactMarker(message.text) ||
      IGNORED_ARTIFACT_TOOLS.has(message.toolName ?? '')
    ) {
      continue;
    }

    const rawArgs = message.toolCallId ? callArgsById.get(message.toolCallId) : undefined;

    const found = extractClaudeArtifacts(
      toolOutputText(message.text),
      rawArgs ? tryParseJson(rawArgs) : undefined,
    ).filter(({ id }) => !only || only.has(id));

    if (found.length === 0) continue;

    for (const item of found) {
      const title = item.title ?? latest.get(item.id)?.title;

      latest.set(item.id, { id: item.id, url: item.url, ...(title ? { title } : {}) });
    }

    byMessage.set(
      message.id,
      found.map(({ id }) => id),
    );
  }

  return { latest, byMessage };
};

export const attachClaudeArtifacts = (
  messages: Message[],
  known: readonly ClaudeArtifact[] = [],
  only?: ReadonlySet<string>,
): { messages: Message[]; artifacts: ClaudeArtifact[] } => {
  const { latest, byMessage } = detectedInTools(messages, only);

  if (latest.size === 0) return { messages, artifacts: [] };

  const knownById = new Map(known.map((item) => [item.id, item]));
  const resolved = new Map<string, ClaudeArtifact>();

  for (const entry of latest.values()) {
    const artifact = resolveArtifact(entry, knownById);

    if (artifact) resolved.set(entry.id, artifact);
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
