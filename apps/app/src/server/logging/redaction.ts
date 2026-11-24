import { getConsoleSink, type TextFormatter } from '@logtape/logtape';
import { DEFAULT_REDACT_FIELDS, redactByField, redactByPattern } from '@logtape/redaction';
import { SECRET_PATTERNS } from '@visor/shared/secret-text';

const REDACTED = '[REDACTED]';

// Request bodies and language-server messages carry file contents, so those fields never print.
const FIELDS = [
  ...DEFAULT_REDACT_FIELDS,
  /cookie/i,
  /session/i,
  /^(?:body|contents?|params|payload)$/i,
];

/** A console sink that drops secret fields and masks token-like text before anything prints. */
export const redactedConsoleSink = (formatter: TextFormatter, output?: Console) =>
  redactByField(
    getConsoleSink({ formatter: redactByPattern(formatter, SECRET_PATTERNS), console: output }),
    { fieldPatterns: FIELDS, action: () => REDACTED },
  );
