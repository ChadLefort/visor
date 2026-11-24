const REDACTED = '[REDACTED]';

/**
 * What looks like a token, key or password in text, and what takes its place. A replacement is a
 * plain template, with `$1` for the first group, so the iPhone app can run the same rules.
 */
export const SECRET_PATTERNS: readonly { pattern: RegExp; replacement: string }[] = [
  { pattern: /eyJ[a-zA-Z0-9_-]*\.[a-zA-Z0-9_-]*\.[a-zA-Z0-9_-]*/g, replacement: '[JWT REDACTED]' },
  { pattern: /\b(Bearer|Basic|token)\s+[\w.~+/=-]{8,}/gi, replacement: `$1 ${REDACTED}` },
  {
    pattern:
      /\b(?:gh[pousr]_\w{20,}|github_pat_\w{20,}|sk-[\w-]{20,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16})\b/g,
    replacement: REDACTED,
  },
  {
    pattern:
      /\b([\w-]*(?:token|secret|password|passwd|api[_-]?key|authorization|cookie)["']?\s*[:=]\s*["']?)[^\s"'&,;]+/gi,
    replacement: `$1${REDACTED}`,
  },
];

/** Text with what looks like a token, key or password masked, for text that leaves Visor's own views. */
export const maskSecrets = (text: string) =>
  SECRET_PATTERNS.reduce(
    (masked, { pattern, replacement }) => masked.replace(pattern, replacement),
    text,
  );
