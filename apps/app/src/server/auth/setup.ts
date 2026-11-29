import { createInterface } from 'node:readline/promises';

import { reportCommandFailure } from '~/server/logging/logging';
import { resolveDatabase } from '~/server/runtime/config';
import { defaultSettings } from '~/server/settings/settings';

import { bootstrapOwner } from './owner-store';
import { passwordPrompt } from './passwords/password-prompt';

export const setupOwner = async () => {
  if (process.argv.length > 2) {
    throw new Error('Owner setup takes no arguments. Use the local prompts.');
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Owner setup requires a local TTY.');
  }

  const settings = defaultSettings();
  const database = resolveDatabase(process.env.VISOR_DATABASE);
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  let username: string;
  let name: string;
  let email: string;

  try {
    username = await terminal.question('Username: ');
    name = await terminal.question('Display name: ');
    email = await terminal.question('Email (stored locally; no email is sent): ');
  } finally {
    terminal.close();
  }

  const password = await passwordPrompt('Password (12–128 characters; not echoed): ');
  const confirmation = await passwordPrompt('Confirm password: ');

  if (password !== confirmation) throw new Error('Passwords do not match.');

  await bootstrapOwner(
    { database, origin: settings.origin },
    { username, name, email, password },
    settings,
  );
  console.log('Owner created. Start Visor and sign in with your username and password.');
};

if (import.meta.main) {
  try {
    await setupOwner();
  } catch (error) {
    await reportCommandFailure(
      'owner-setup',
      'Owner setup failed. Check your inputs, private profile permissions, and that no other Visor process owns this profile. Existing accounts are never replaced.',
      error,
    );
  }
}
