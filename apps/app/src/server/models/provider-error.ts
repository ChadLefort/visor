import * as z from 'zod';

// Providers fail with their status then their JSON body, as in `400 {"error":{"message":...}}`.
const STATUS_AND_BODY = /^(\d{3}) (\{.*\})$/s;

const ErrorBody = z.object({ error: z.object({ message: z.string() }) });

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** A provider's error as its status and own message, or the text as it came when it isn't one. */
export const readableProviderError = (message: string) => {
  const match = STATUS_AND_BODY.exec(message);

  if (!match) return message;

  const body = ErrorBody.safeParse(parseJson(match[2]));

  return body.success ? `${match[1]}: ${body.data.error.message}` : message;
};
