// Reading JSON nobody has validated, like a CLI's output, without a schema for every field.

export type Raw = Record<string, unknown>;

/**
 * What a name GitHub reports may not hold: control characters, and the bidirectional overrides and
 * isolates that can make text read differently from what it is. Emoji joiners and soft hyphens, which
 * repositories really use in check and workflow names, are fine.
 */
export const UNSAFE_NAME_CHARACTERS = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u;

/** Text longer than this is shown as it is rather than parsed as JSON, which would hold up the page. */
export const MAX_PARSE_LENGTH = 2_000_000;

export const isRecord = (value: unknown): value is Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** The object, or an empty one for anything else, so a missing field reads as absent. */
export const record = (value: unknown): Raw => (isRecord(value) ? value : {});

export const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.map(record) : []);

export const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** A finite number, or 0 for anything else. */
export const count = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

/**
 * Readers for metadata that must have the right shape, like what gh reports about CI: each throws
 * `fail()` rather than reading a wrong shape as empty. Text is short and free of control and
 * format characters, so it can be shown as is; `unshown` can allow format characters instead,
 * for names people write with emoji joiners or soft hyphens.
 */
export const strictShape = (fail: () => Error, unshown = /[\p{Cc}\p{Cf}]/u) => {
  const record = (value: unknown): Raw => {
    if (!isRecord(value)) throw fail();

    return value;
  };

  const text = (value: unknown, max = 300): string => {
    if (typeof value !== 'string' || value.length > max || unshown.test(value)) throw fail();

    return value;
  };

  const list = (value: unknown, max = 500): unknown[] => {
    if (!Array.isArray(value) || value.length > max) throw fail();

    return value;
  };

  const positive = (value: unknown): number => {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw fail();

    return value;
  };

  return { record, text, list, positive };
};
