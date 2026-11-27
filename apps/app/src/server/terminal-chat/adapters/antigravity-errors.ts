import { join } from 'node:path';

import { sanitizeSessionId } from '../normalize';
import { openReadonlySqlite } from './shared';

const ERROR_STEP_TYPE = 17;
const utf8 = new TextDecoder();

export type AntigravityErrorStep = {
  idx: number;
  text: string;
};

const readVarint = (bytes: Uint8Array, start: number): { value: bigint; next: number } | null => {
  let value = 0n;
  let shift = 0n;
  let offset = start;

  while (offset < bytes.length && shift < 70n) {
    const byte = BigInt(bytes[offset++]!);

    value |= (byte & 0x7fn) << shift;

    if ((byte & 0x80n) === 0n) return { value, next: offset };

    shift += 7n;
  }

  return null;
};

// Reads length-delimited (wire type 2) slices keyed by protobuf field number, skipping other wire types.
const readLengthFields = (bytes: Uint8Array): Map<number, Uint8Array[]> => {
  const fields = new Map<number, Uint8Array[]>();
  let offset = 0;

  while (offset < bytes.length) {
    const tag = readVarint(bytes, offset);

    if (!tag) break;

    offset = tag.next;

    const fieldNumber = Number(tag.value >> 3n);
    const wireType = Number(tag.value & 7n);

    if (wireType === 0) {
      const skipped = readVarint(bytes, offset);

      if (!skipped) break;

      offset = skipped.next;
    } else if (wireType === 1) {
      offset += 8;
    } else if (wireType === 5) {
      offset += 4;
    } else if (wireType === 2) {
      const length = readVarint(bytes, offset);

      if (!length || length.value > BigInt(bytes.length - length.next)) break;

      const size = Number(length.value);
      const slice = bytes.subarray(length.next, length.next + size);
      const list = fields.get(fieldNumber) ?? [];

      list.push(slice);
      fields.set(fieldNumber, list);
      offset = length.next + size;
    } else {
      break;
    }
  }

  return fields;
};

const firstUtf8Field = (fields: Map<number, Uint8Array[]>, fieldNumber: number): string => {
  const slice = fields.get(fieldNumber)?.[0];

  return slice ? utf8.decode(slice).trim() : '';
};

const formatAntigravityError = (userMessage: string, shortError: string, errorId: string) => {
  const primary = userMessage || shortError;

  if (!primary) return '';

  const parts = [primary];

  if (shortError && userMessage && !shortError.includes(userMessage)) parts.push(shortError);

  if (errorId && !primary.includes(errorId)) parts.push(`Error ID: ${errorId}`);

  return parts.join('\n');
};

/** Decodes an Antigravity `ERROR_MESSAGE` (`step_type = 17`) protobuf payload into readable text. */
export const decodeAntigravityErrorPayload = (payload: Uint8Array): string | undefined => {
  const errorStep = readLengthFields(payload).get(24)?.[0];

  if (!errorStep) return undefined;

  const detailBytes = readLengthFields(errorStep).get(3)?.[0];

  if (!detailBytes) return undefined;

  const details = readLengthFields(detailBytes);

  const formatted = formatAntigravityError(
    firstUtf8Field(details, 1),
    firstUtf8Field(details, 2),
    firstUtf8Field(details, 6),
  );

  return formatted || undefined;
};

type ErrorStepRow = {
  idx: number;
  step_payload: Uint8Array | null;
};

export const antigravityConversationDbPath = (antigravityDir: string, sessionId: string) =>
  join(antigravityDir, 'conversations', `${sessionId}.db`);

/** Reads `ERROR_MESSAGE` steps omitted from Antigravity's JSONL transcript from its SQLite DB. */
export const readAntigravityConversationErrors = (
  antigravityDir: string,
  sessionId: string,
): AntigravityErrorStep[] => {
  const safeId = sanitizeSessionId(sessionId);

  if (!safeId) return [];

  const db = openReadonlySqlite(antigravityConversationDbPath(antigravityDir, safeId));

  if (!db) return [];

  try {
    const rows = db
      .query<ErrorStepRow, [number]>(
        'SELECT idx, step_payload FROM steps WHERE step_type = ? AND step_payload IS NOT NULL ORDER BY idx ASC',
      )
      .all(ERROR_STEP_TYPE);

    const errors: AntigravityErrorStep[] = [];

    for (const row of rows) {
      if (!(row.step_payload instanceof Uint8Array)) continue;

      const message = decodeAntigravityErrorPayload(row.step_payload);

      if (message) errors.push({ idx: row.idx, text: message });
    }

    return errors;
  } catch {
    return [];
  } finally {
    db.close();
  }
};
