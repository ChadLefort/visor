import { expect, it } from 'bun:test';

import {
  canReportStage,
  isGeneralChat,
  isIdleChat,
  needsOwner,
  remoteWaitingLabel,
  repliedWhereAsked,
} from './types';

it('a waiting chat is idle rather than asking for the owner, until it has something for them', () => {
  const chat = { kind: 'chat', status: 'waiting' } as const;

  expect(isIdleChat(chat)).toBe(true);
  expect(needsOwner(chat)).toBe(false);
  expect(needsOwner({ ...chat, unseenCompletion: true })).toBe(true);
  expect(needsOwner({ ...chat, question: 'Force push now?' })).toBe(true);

  // A ticket that waits is waiting on the owner, and a decision always is.
  expect(needsOwner({ kind: 'coding', status: 'waiting' })).toBe(true);
  expect(needsOwner({ kind: 'chat', status: 'approval' })).toBe(true);
  expect(needsOwner({ kind: 'chat', status: 'blocked' })).toBe(true);
  expect(needsOwner({ kind: 'chat', status: 'running' })).toBe(false);
  // An item from a linked instance says what it's waiting on but not what kind it is.
  expect(needsOwner({ status: 'waiting' })).toBe(true);
});

it('a stage can be reported while its work is under way or held up, not once it is over or awaiting approval', () => {
  for (const status of ['running', 'waiting', 'blocked'] as const)
    expect([status, canReportStage({ status })]).toEqual([status, true]);

  for (const status of ['completed', 'stopped', 'approval'] as const)
    expect([status, canReportStage({ status })]).toEqual([status, false]);
});

it('recognizes only chats outside every repository and workspace as general chats', () => {
  for (const kind of ['coding', 'general', 'chat'] as const) {
    expect(isGeneralChat({ kind })).toBe(kind === 'chat');

    for (const field of ['sourceRepo', 'repository', 'workspace'] as const) {
      expect(isGeneralChat({ kind, [field]: '/fixture/repo' })).toBe(false);
    }
  }
});

it("leaves a chat another instance asked for out of Needs you, and puts who it waits on in the asking chat's", () => {
  const linkedFrom = {
    instance: { url: 'https://mac.example.test', name: 'MacBook' },
    chat: { key: 'chat-origin', summary: 'Fix the login bug', path: '/chat/chat-origin' },
  };

  const remoteWaiting = {
    instance: { url: 'https://glados.example.test', name: 'GLaDOS' },
    chat: { key: 'chat-remote', summary: 'Run the audit' },
    kind: 'question' as const,
  };

  for (const status of ['blocked', 'approval', 'waiting'] as const)
    expect(
      needsOwner({ status, kind: 'chat', question: 'Now?', unseenCompletion: true, linkedFrom }),
    ).toBe(false);

  expect(needsOwner({ status: 'waiting', kind: 'chat', remoteWaiting })).toBe(true);
  expect(remoteWaitingLabel(remoteWaiting)).toBe('GLaDOS asks a question');
  expect(remoteWaitingLabel({ ...remoteWaiting, kind: 'approval' })).toBe(
    'GLaDOS needs your approval',
  );
});

it('a reply reached the owner where they asked only in a conversation on Home Assistant or Discord', () => {
  for (const origin of ['voice', 'discord'] as const) {
    expect(repliedWhereAsked({ kind: 'chat', origin, repliedThere: true })).toBe(true);
    // Visor's own later turn, or a reply that couldn't go out, isn't marked.
    expect(repliedWhereAsked({ kind: 'chat', origin })).toBe(false);
    // Only chats: a staged card, or a linked item without a kind, which is staged work.
    expect(repliedWhereAsked({ kind: 'general', origin, repliedThere: true })).toBe(false);
    expect(repliedWhereAsked({ origin, repliedThere: true })).toBe(false);
  }

  // A cron's report or the heartbeat's message that also goes to Discord is still news here.
  for (const origin of ['cron', 'heartbeat', 'agent', undefined] as const)
    expect(repliedWhereAsked({ kind: 'chat', origin, repliedThere: true })).toBe(false);
});

it('leaves a reply that reached the owner where they asked out of Needs you, finished or asking', () => {
  const remoteWaiting = {
    instance: { url: 'https://tower.example.test', name: 'Tower' },
    chat: { key: 'chat-remote', summary: 'Check the lights' },
    kind: 'question' as const,
  };

  const states = [
    { status: 'waiting', unseenCompletion: true },
    { status: 'waiting', question: 'Which light?' },
  ] as const;

  for (const state of states) {
    for (const origin of ['voice', 'discord'] as const) {
      expect(needsOwner({ kind: 'chat', origin, repliedThere: true, ...state })).toBe(false);
      // Not delivered there, or a turn Visor started on its own: it's the app's to tell.
      expect(needsOwner({ kind: 'chat', origin, ...state })).toBe(true);
    }

    for (const origin of ['cron', 'heartbeat', undefined] as const)
      expect(needsOwner({ kind: 'chat', origin, repliedThere: true, ...state })).toBe(true);
  }

  // A chat it started on another instance waiting on the owner was never said on Discord.
  expect(
    needsOwner({
      kind: 'chat',
      status: 'waiting',
      origin: 'discord',
      repliedThere: true,
      remoteWaiting,
    }),
  ).toBe(true);

  // A chat turned into a local task keeps its origin, but its stages wait on the owner in the app.
  for (const kind of ['coding', 'general'] as const)
    for (const status of ['waiting', 'blocked', 'approval'] as const)
      expect(needsOwner({ kind, status, origin: 'discord', repliedThere: true })).toBe(true);
});
