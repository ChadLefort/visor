import { PASSWORD_MIN_LENGTH } from './auth';

export type PasswordStrengthLevel = 0 | 1 | 2 | 3 | 4;

export type PasswordStrength = {
  level: PasswordStrengthLevel;
  label: string;
  hint?: string;
};

const WEAK_WORDS = new Set([
  'access',
  'account',
  'admin',
  'administrator',
  'baseball',
  'changeme',
  'charlie',
  'computer',
  'default',
  'dragon',
  'example',
  'football',
  'freedom',
  'guest',
  'hello',
  'hunter',
  'iloveyou',
  'internet',
  'letmein',
  'login',
  'master',
  'michael',
  'monkey',
  'open',
  'passphrase',
  'password',
  'princess',
  'qwerty',
  'qwertyuiop',
  'root',
  'sample',
  'secret',
  'security',
  'service',
  'shadow',
  'start',
  'sunshine',
  'superman',
  'system',
  'test',
  'testing',
  'trustno',
  'visor',
  'welcome',
  'whatever',
  'world',
]);

const KEYBOARD_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

const LEET_MAP_I: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
  '!': 'i',
};

const LEET_MAP_L: Record<string, string> = { ...LEET_MAP_I, '1': 'l' };

const decodeLeet = (value: string, map: Record<string, string>) =>
  value.replace(/[013457@$!]/g, (char) => map[char] ?? char);

const collapseRepeatedUnit = (value: string) => {
  const match = /^(.{2,})\1+$/.exec(value);

  return match?.[1] ?? value;
};

const hasRepeatedRun = (value: string) => /(.)\1{3,}/.test(value);

const hasRepeatedPattern = (value: string) => /^(.{1,})\1+$/.test(value.toLowerCase());

const hasSequentialRun = (lower: string) => {
  for (let index = 0; index <= lower.length - 4; index += 1) {
    const a = lower.charCodeAt(index);
    const b = lower.charCodeAt(index + 1);
    const c = lower.charCodeAt(index + 2);
    const d = lower.charCodeAt(index + 3);
    const isDigit = a >= 48 && a <= 57 && d >= 48 && d <= 57;
    const isAlpha = a >= 97 && a <= 122 && d >= 97 && d <= 122;

    if (!isDigit && !isAlpha) continue;

    if (b === a + 1 && c === b + 1 && d === c + 1) return true;

    if (b === a - 1 && c === b - 1 && d === c - 1) return true;
  }

  return false;
};

const hasKeyboardWalk = (lower: string) =>
  KEYBOARD_ROWS.some((row) => {
    const reversed = [...row].reverse().join('');

    for (let index = 0; index <= row.length - 4; index += 1) {
      if (lower.includes(row.slice(index, index + 4))) return true;

      if (lower.includes(reversed.slice(index, index + 4))) return true;
    }

    return false;
  });

const hasSimpleSequence = (value: string) => {
  const lower = value.toLowerCase();

  return hasSequentialRun(lower) || hasKeyboardWalk(lower);
};

const weakCandidates = (value: string) => {
  const lower = value.trim().toLowerCase();
  const strippedBoth = lower.replace(/^[\d\W_]+|[\d\W_]+$/g, '');
  const strippedEnd = lower.replace(/[\d\W_]+$/g, '');
  const bases = new Set([lower, strippedBoth, strippedEnd]);
  const candidates = new Set<string>();

  for (const base of bases) {
    if (!base) continue;

    for (const variant of [base, decodeLeet(base, LEET_MAP_I), decodeLeet(base, LEET_MAP_L)]) {
      const cleaned = variant.replace(/[^a-z]/g, '');

      if (!cleaned) continue;

      candidates.add(cleaned);
      candidates.add(collapseRepeatedUnit(cleaned));
    }
  }

  return candidates;
};

const isWeakWordPattern = (value: string) => {
  for (const candidate of weakCandidates(value)) {
    if (WEAK_WORDS.has(candidate)) return true;
  }

  const tokens = value
    .trim()
    .toLowerCase()
    .split(/[\s\-_.,!@#$%^&*+=0-9]+/)
    .filter((token) => token.length >= 2);

  if (!tokens.length) return false;

  const uniqueTokens = new Set(tokens);

  if (uniqueTokens.size === 1 && tokens.length >= 2) return true;

  return [...uniqueTokens].every(
    (token) =>
      WEAK_WORDS.has(token) ||
      WEAK_WORDS.has(decodeLeet(token, LEET_MAP_I)) ||
      WEAK_WORDS.has(decodeLeet(token, LEET_MAP_L)),
  );
};

const disallowTokens = (disallow: readonly string[]) => {
  const tokens: string[] = [];

  for (const raw of disallow) {
    const trimmed = raw.trim().toLowerCase();

    if (trimmed.length < 3) continue;

    const localPart = trimmed.includes('@') ? (trimmed.split('@')[0] ?? trimmed) : trimmed;

    if (localPart.length >= 3) tokens.push(localPart);

    for (const part of localPart.split(/[\s._+-]+/)) {
      if (part.length >= 3) tokens.push(part);
    }
  }

  return tokens;
};

const containsDisallowed = (password: string, disallow: readonly string[]) => {
  const tokens = disallowTokens(disallow);

  if (!tokens.length) return false;

  const lower = password.toLowerCase();
  const decodedI = decodeLeet(lower, LEET_MAP_I);
  const decodedL = decodeLeet(lower, LEET_MAP_L);

  return tokens.some(
    (token) => lower.includes(token) || decodedI.includes(token) || decodedL.includes(token),
  );
};

const distinctWordCount = (value: string) =>
  new Set(
    value
      .trim()
      .toLowerCase()
      .split(/[\s\-_./]+/)
      .filter((part) => part.length >= 2),
  ).size;

/**
 * Advisory NIST SP 800-63B password strength scorer (0-4). Scores length, uniqueness, and
 * multi-word passphrases without rewarding character-class checklists, while flagging common
 * breached words, trivial suffixes, repetitions, sequences, and owner identity terms.
 */
export const scorePassword = (
  password: string,
  disallow: readonly string[] = [],
): PasswordStrength => {
  if (!password) return { level: 0, label: 'Enter a password' };

  if (password.length < PASSWORD_MIN_LENGTH) {
    const remaining = PASSWORD_MIN_LENGTH - password.length;

    return {
      level: 0,
      label: 'Too short',
      hint: `Add ${remaining} more ${remaining === 1 ? 'character' : 'characters'}.`,
    };
  }

  if (containsDisallowed(password, disallow)) {
    return { level: 1, label: 'Weak', hint: 'Avoid using your name or username.' };
  }

  if (isWeakWordPattern(password)) {
    return { level: 1, label: 'Weak', hint: 'Avoid common words and simple variations.' };
  }

  const uniqueChars = new Set(password).size;

  if (
    hasRepeatedRun(password) ||
    hasRepeatedPattern(password) ||
    hasSimpleSequence(password) ||
    uniqueChars < 6 ||
    /^\d+$/.test(password)
  ) {
    return { level: 1, label: 'Weak', hint: 'Avoid repeated characters or common sequences.' };
  }

  const words = distinctWordCount(password);

  if ((words >= 4 && password.length >= 16) || (password.length >= 20 && uniqueChars >= 10)) {
    return { level: 4, label: 'Very strong' };
  }

  if ((words >= 3 && password.length >= 16) || (password.length >= 16 && uniqueChars >= 8)) {
    return { level: 3, label: 'Strong' };
  }

  return { level: 2, label: 'Fair', hint: 'A longer passphrase makes it stronger.' };
};
