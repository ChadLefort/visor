import { MAX_PARSE_LENGTH } from './wire';

export const tryParse = <T>(parse: () => T): T | undefined => {
  try {
    return parse();
  } catch {
    return undefined;
  }
};

export const tryParseJson = (text: string): unknown =>
  text.length > MAX_PARSE_LENGTH ? undefined : tryParse((): unknown => JSON.parse(text));
