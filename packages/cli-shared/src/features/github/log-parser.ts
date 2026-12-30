import type { CliColor } from '@visor/cli-shared/theme/colors';
import { logLineParts } from '@visor/shared/ci/log';

export type GithubLogLine = {
  text: string;
  color: CliColor;
  content: string;
  bold: boolean;
};

const ESCAPE = String.fromCharCode(0x1b);

// oxlint-disable-next-line visor/comments -- how gh run view --log prints colors
// gh prints colors in caret form (^[[36;1m).
const withEscapes = (raw: string) => raw.replaceAll(/\^\[\[([0-9;]*)m/g, `${ESCAPE}[$1m`);

const extractMessage = (raw: string): string => {
  const parts = raw.split('\t');
  const message = parts.length >= 3 ? parts.slice(2).join('\t') : raw;

  return message.slice(logLineParts(message).prefix);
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

const NOTHING_WRONG = /\b(?:0|no) (?:errors?|fail\w*|warnings?)\b/g;

const resolveContentColor = (text: string, initialColor: CliColor): CliColor => {
  const normalized = text.toLowerCase().replaceAll(NOTHING_WRONG, '');

  if (normalized.includes('error') || normalized.includes('fail')) return 'error';

  if (normalized.includes('warning') || normalized.includes('warn')) return 'warn';

  if (text.startsWith('Run ') || text.startsWith('> ') || text.startsWith('$ ')) return 'secondary';

  return initialColor;
};

export const parseGithubLogLine = (raw: string): GithubLogLine | null => {
  const message = extractMessage(withEscapes(raw));
  const plainMessage = Bun.stripANSI(message);

  if (!plainMessage.trim()) return null;

  const prefixed = applyPrefixRule(message, plainMessage);

  if (!prefixed) return null;

  const text = Bun.stripANSI(prefixed.content);

  if (!text.trim()) return null;

  return {
    text,
    color: resolveContentColor(text, prefixed.color),
    content: prefixed.content,
    bold: prefixed.forceBold,
  };
};
