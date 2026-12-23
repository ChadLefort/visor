import { expect, test } from 'bun:test';

import { startedChat, startedChatText } from '../chats/chats';
import { fileContext, messageFileContext } from './file-context';

test('a message comes back without the file contents the backend added, naming their paths', () => {
  const context = fileContext([
    { path: 'src/app.ts', content: 'export const answer = 42;\n' },
    { path: 'README.md', content: '# Fixture\n\nAttached file context in prose.\n' },
  ]);

  expect(messageFileContext(`Read @src/app.ts\n\n${context}`)).toEqual({
    text: 'Read @src/app.ts',
    paths: ['src/app.ts', 'README.md'],
  });
  expect(messageFileContext(context)).toEqual({ text: '', paths: ['src/app.ts', 'README.md'] });
  expect(messageFileContext('No files here.')).toEqual({ text: 'No files here.', paths: [] });
  expect(messageFileContext(`${context.split('\n')[0]}\nnot json`).paths).toEqual([]);
});

test("hand_off's chat answer names the chat it started, and the linked instance it's on", () => {
  const here = { key: 'chat-1', summary: 'Fix the "flaky" test' };
  const there = { ...here, instance: { name: 'iMac: home', url: 'https://mac.example.test' } };

  expect(startedChat(startedChatText(here))).toEqual(here);
  expect(startedChat(startedChatText(there))).toEqual(there);
  expect(startedChat(startedChatText({ ...there, continued: true }))).toEqual({
    ...there,
    continued: true,
  });

  const inVm = { ...here, instance: { name: 'site VM', url: '' } };

  expect(startedChat(startedChatText(inVm))).toEqual(inVm);
  expect(startedChat('Started nothing.')).toBeUndefined();
});
