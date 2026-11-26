import { PASSWORD_MIN_LENGTH } from './auth';

export type PasswordStrengthLevel = 0 | 1 | 2 | 3 | 4;

export type PasswordStrength = {
  level: PasswordStrengthLevel;
  label: string;
  hint?: string;
};

const WEAK_WORDS = new Set([
  'password',
  'passphrase',
  'visor',
  'qwerty',
  'admin',
  'letmein',
  'welcome',
]);

const hasRepeatedRun = (value: string) => /(.)\1{3,}/.test(value);

const hasSimpleSequence = (value: string) => {
  const lower = value.toLowerCase();

  return [
    '0123',
    '1234',
    '2345',
    '3456',
    '4567',
    '5678',
    '6789',
    'abcd',
    'qwer',
    'asdf',
    'zxcv',
  ].some((run) => lower.includes(run));
};

const characterClasses = (value: string) => {
  let classes = 0;

  if (/[a-z]/.test(value)) classes += 1;

  if (/[A-Z]/.test(value)) classes += 1;

  if (/\d/.test(value)) classes += 1;

  if (/[^a-zA-Z0-9]/.test(value)) classes += 1;

  return classes;
};

const containsDisallowed = (lower: string, disallow: readonly string[]) =>
  disallow.some((term) => {
    const normalized = term.trim().toLowerCase();

    return normalized.length >= 3 && lower.includes(normalized);
  });

const wordCount = (value: string) =>
  value
    .trim()
    .split(/[\s\-_.]+/)
    .filter((part) => part.length >= 2).length;

/**
 * Advisory NIST SP 800-63B password strength scorer (0–4). Never blocks submission with symbol
 * checklists; rewards length and passphrase entropy while flagging common patterns and owner names.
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

  const lower = password.toLowerCase();
  const classes = characterClasses(password);
  const words = wordCount(password);

  if (containsDisallowed(lower, disallow)) {
    return { level: 1, label: 'Weak', hint: 'Avoid using your name or username.' };
  }

  if (WEAK_WORDS.has(lower) || hasRepeatedRun(password) || hasSimpleSequence(password)) {
    return { level: 1, label: 'Weak', hint: 'Avoid repeated characters or common sequences.' };
  }

  if (classes === 1 && words < 3 && password.length < 16) {
    return { level: 1, label: 'Weak', hint: 'Use a longer passphrase or mix character types.' };
  }

  if (
    (password.length >= 20 && (classes >= 2 || words >= 4)) ||
    (password.length >= 16 && classes >= 3) ||
    (words >= 4 && password.length >= 16)
  ) {
    return { level: 4, label: 'Very strong' };
  }

  if (password.length >= 16 || classes >= 3 || words >= 3) {
    return { level: 3, label: 'Strong' };
  }

  return { level: 2, label: 'Fair', hint: 'A few more characters makes it stronger.' };
};
