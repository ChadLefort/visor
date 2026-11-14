import { getConsoleSink, type TextFormatter } from '@logtape/logtape';
import {
  DEFAULT_REDACT_FIELDS,
  JWT_PATTERN,
  redactByField,
  redactByPattern,
  type RedactionPatterns,
} from '@logtape/redaction';

const REDACTED = '[REDACTED]';

// Request bodies and language-server messages carry file contents, so those fields never print.
const FIELDS = [
  ...DEFAULT_REDACT_FIELDS,
  /cookie/i,
  /session/i,
  /^(?:body|contents?|params|payload)$/i,
];

// What slips through in a message or an error's text rather than a named field.
const PATTERNS: RedactionPatterns = [
  JWT_PATTERN,
  {
    pattern: /\b(Bearer|Basic|token)\s+[\w.~+/=-]{8,}/gi,
    replacement: (_match, scheme: string) => `${scheme} ${REDACTED}`,
  },
  {
    pattern:
      /\b(?:gh[pousr]_\w{20,}|github_pat_\w{20,}|sk-[\w-]{20,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16})\b/g,
    replacement: REDACTED,
  },
  {
    pattern:
      /\b([\w-]*(?:token|secret|password|passwd|api[_-]?key|authorization|cookie)["']?\s*[:=]\s*["']?)[^\s"'&,;]+/gi,
    replacement: (_match, name: string) => `${name}${REDACTED}`,
  },
];

/** Text with what looks like a token, key or password masked, for text that leaves Visor's own views. */
export const redactSecrets = (text: string) =>
  PATTERNS.reduce(
    (redacted, { pattern, replacement }) =>
      typeof replacement === 'string'
        ? redacted.replace(pattern, replacement)
        : redacted.replace(pattern, replacement),
    text,
  );

/** A console sink that drops secret fields and masks token-like text before anything prints. */
export const redactedConsoleSink = (formatter: TextFormatter, output?: Console) =>
  redactByField(
    getConsoleSink({ formatter: redactByPattern(formatter, PATTERNS), console: output }),
    { fieldPatterns: FIELDS, action: () => REDACTED },
  );
