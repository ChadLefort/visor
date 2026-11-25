import { scrubMessage } from '@visor/shared/error-report-scrub';

/** What a span of Pi Durable work says about itself, and the only attributes besides Sentry's own that leave. */
const KEPT_ATTRIBUTES = new Set([
  'gen_ai.operation.name',
  'gen_ai.agent.name',
  'gen_ai.request.model',
  'gen_ai.system',
  'gen_ai.tool.name',
]);

/**
 * Whether a trace is sampled: Pi Durable's runs and tool calls always, anything else never, so
 * nothing about requests, files or the database is traced.
 */
export const sampleTrace = ({
  attributes,
}: {
  attributes?: Record<string, unknown> | undefined;
}) =>
  typeof attributes?.['sentry.op'] === 'string' && attributes['sentry.op'].startsWith('gen_ai.')
    ? 1
    : 0;

// Sentry repeats a trace's first span name as an attribute of each span.
const NAMES = 'sentry.segment.name';

// An attribute is its value, or the value and its type.
const scrubbedName = (value: unknown) =>
  typeof value === 'string'
    ? scrubMessage(value)
    : typeof value === 'object' &&
        value !== null &&
        'value' in value &&
        typeof value.value === 'string'
      ? { ...value, value: scrubMessage(value.value) }
      : value;

type Span = { name: string; attributes: Record<string, unknown> };

/**
 * A span as it leaves: its name with what it quotes taken out, and only the attributes above and
 * Sentry's own. Prompts, replies, tool arguments and results, token counts and every other
 * `gen_ai` attribute are dropped even if something set them.
 */
export const scrubSpan = <S extends Span>(span: S): S => {
  span.name = scrubMessage(span.name);
  span.attributes = Object.fromEntries(
    Object.entries(span.attributes)
      .filter(([key]) => key.startsWith('sentry.') || KEPT_ATTRIBUTES.has(key))
      .map(([key, value]) => [key, key === NAMES ? scrubbedName(value) : value]),
  );

  return span;
};
