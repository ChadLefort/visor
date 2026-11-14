import { expect, test } from 'bun:test';

import { memoryStorage } from '@visor/testing/memory-storage.fixture';

import { editorSettings } from '../settings/store';
import {
  languageSettings,
  languagesSeen,
  noteLanguageSeen,
  setLanguageSettings,
  subscribeLanguageSettings,
} from './language-settings';

const saved = memoryStorage();

test('a language is noted once, in order, and only a change to the settings is heard', () => {
  let heard = 0;

  const stop = subscribeLanguageSettings(() => {
    heard += 1;
  });

  noteLanguageSeen('Rust');
  noteLanguageSeen('Go');
  noteLanguageSeen('Rust');
  expect(languagesSeen()).toEqual(['Go', 'Rust']);

  editorSettings.setState({ formatOnSave: false });
  setLanguageSettings({ Rust: { width: 4 } });
  expect(languageSettings()).toEqual({ Rust: { width: 4 } });
  expect(heard).toBe(1);
  stop();
  editorSettings.setState({ formatOnSave: true });
});

test('a language seen in another window isn’t lost to one seen here', () => {
  noteLanguageSeen('Go');
  saved.set(
    'visor:editor:settings',
    JSON.stringify({ state: { languagesSeen: ['Go', 'Python'] }, version: 1 }),
  );
  noteLanguageSeen('Rust');

  expect(languagesSeen()).toEqual(['Go', 'Python', 'Rust']);
});
