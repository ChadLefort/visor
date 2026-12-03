import { scrubMessage } from '@visor/shared/error-reports/error-report-scrub';
import * as z from 'zod/mini';

const KEPT_ATTRIBUTES = new Set([
  'gen_ai.operation.name',
  'gen_ai.agent.name',
  'gen_ai.request.model',
  'gen_ai.system',
  'gen_ai.tool.name',
]);

export const sampleTrace = ({
  attributes,
}: {
  attributes?: Record<string, unknown> | undefined;
}) =>
  typeof attributes?.['sentry.op'] === 'string' && attributes['sentry.op'].startsWith('gen_ai.')
    ? 1
    : 0;

// Sentry repeats the trace's root span name in this attribute on every child span.
const NAMES = 'sentry.segment.name';

const NamedSchema = z.looseObject({ value: z.string() });

const scrubbedName = (value: unknown) => {
  if (typeof value === 'string') return scrubMessage(value);

  const named = z.safeParse(NamedSchema, value);

  return named.success ? { ...named.data, value: scrubMessage(named.data.value) } : value;
};

type Span = { name: string; attributes: Record<string, unknown> };

export const scrubSpan = <S extends Span>(span: S): S => {
  span.name = scrubMessage(span.name);
  span.attributes = Object.fromEntries(
    Object.entries(span.attributes)
      .filter(([key]) => key.startsWith('sentry.') || KEPT_ATTRIBUTES.has(key))
      .map(([key, value]) => [key, key === NAMES ? scrubbedName(value) : value]),
  );

  return span;
};
