const REDACTED = '[REDACTED]';

type Replacement = string | ((match: string, ...groups: string[]) => string);

/** What looks like a token, key or password in text, and what takes its place. */
export const SECRET_PATTERNS: readonly { pattern: RegExp; replacement: Replacement }[] = [
  { pattern: /eyJ[a-zA-Z0-9_-]*\.[a-zA-Z0-9_-]*\.[a-zA-Z0-9_-]*/g, replacement: '[JWT REDACTED]' },
  {
    pattern: /\b(Bearer|Basic|token)\s+[\w.~+/=-]{8,}/gi,
    replacement: (_match, scheme) => `${scheme} ${REDACTED}`,
  },
  {
    pattern:
      /\b(?:gh[pousr]_\w{20,}|github_pat_\w{20,}|sk-[\w-]{20,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16})\b/g,
    replacement: REDACTED,
  },
  {
    pattern:
      /\b([\w-]*(?:token|secret|password|passwd|api[_-]?key|authorization|cookie)["']?\s*[:=]\s*["']?)[^\s"'&,;]+/gi,
    replacement: (_match, name) => `${name}${REDACTED}`,
  },
];

/** Text with what looks like a token, key or password masked, for text that leaves Visor's own views. */
export const maskSecrets = (text: string) =>
  SECRET_PATTERNS.reduce(
    (masked, { pattern, replacement }) =>
      typeof replacement === 'string'
        ? masked.replace(pattern, replacement)
        : masked.replace(pattern, replacement),
    text,
  );
