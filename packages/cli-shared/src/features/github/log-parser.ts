import {
  type AnsiSegment,
  parseAnsiSegments,
  stripAnsi,
} from '@visor/cli-shared/features/github/ansi';
import type { CliColor } from '@visor/cli-shared/theme/colors';

export type GithubLogLine = {
  text: string;
  /** Its role, which the viewer draws in the current theme. */
  color: CliColor;
  segments: AnsiSegment[];
};

const extractMessage = (raw: string): string => {
  const parts = raw.split('\t');
  const message = parts.length >= 3 ? parts.slice(2).join('\t') : raw;
  const timestampMatch = message.match(/^\uFEFF?\d{4}-\d{2}-\d{2}T[\d:.]+Z\s?(.*)/);

  return timestampMatch ? timestampMatch[1] : message;
};

const withPrefix = (content: string, marker: string, replacement: string): string =>
  content.replace(marker, replacement);

const prefixRules = [
  { marker: '##[group]', replacement: '', color: 'primary', forceBold: true },
  { marker: '##[section]', replacement: '', color: 'blue', forceBold: true },
  { marker: '##[command]', replacement: '$ ', color: 'secondary', forceBold: false },
  { marker: '##[error]', replacement: 'ERROR: ', color: 'error', forceBold: false },
  { marker: '##[warning]', replacement: 'WARN: ', color: 'warn', forceBold: false },
  { marker: '##[notice]', replacement: 'NOTE: ', color: 'success', forceBold: false },
  { marker: '##[debug]', replacement: 'DEBUG: ', color: 'muted', forceBold: false },
] as const;

const applyPrefixRule = (message: string, plainMessage: string) => {
  if (plainMessage.startsWith('##[endgroup]')) return null;

  const rule = prefixRules.find(({ marker }) => plainMessage.startsWith(marker));

  if (!rule) {
    return { content: message, color: 'muted' as const, forceBold: false };
  }

  return {
    content: withPrefix(message, rule.marker, rule.replacement),
    color: rule.color,
    forceBold: rule.forceBold,
  };
};

const resolveContentColor = (text: string, initialColor: CliColor): CliColor => {
  const normalized = text.toLowerCase();

  if (normalized.includes('error') || normalized.includes('fail')) return 'error';

  if (normalized.includes('warning') || normalized.includes('warn')) return 'warn';

  if (text.startsWith('Run ') || text.startsWith('> ') || text.startsWith('$ ')) return 'secondary';

  return initialColor;
};

export const parseGithubLogLine = (raw: string): GithubLogLine | null => {
  const message = extractMessage(raw);
  const plainMessage = stripAnsi(message);

  if (!plainMessage.trim()) return null;

  const prefixed = applyPrefixRule(message, plainMessage);

  if (!prefixed) return null;

  const text = stripAnsi(prefixed.content);

  if (!text.trim()) return null;

  const segments = parseAnsiSegments(prefixed.content).map((segment) => ({
    ...segment,
    bold: prefixed.forceBold || segment.bold,
  }));

  return {
    text,
    color: resolveContentColor(text, prefixed.color),
    segments,
  };
};
