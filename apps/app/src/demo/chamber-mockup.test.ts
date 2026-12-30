import { expect, it } from 'bun:test';

import { settleChat } from '~/server/runtime/application.fixture';

import { openDemoApp } from './heavy-chat/demo-app.fixture';
import { seedPlanning } from './planning';
import { demoScenarios } from './script';
import { shareChamberMockup } from './workspace';

const openDemo = async () => {
  const scenarios = demoScenarios('http://127.0.0.1:9');
  const { app, repository } = await openDemoApp({ scenarios });
  const chambers = scenarios.find(({ key }) => key === 'TEST-436');

  if (!chambers) throw new Error('The demo has no TEST-436.');

  const { key, summary, description } = chambers;

  await app.jira.createTicket({ key, summary, description });

  return { app, repository };
};

it("answers the owner's mockup after TEST-436's research, in the stage the ticket is in", async () => {
  const { app, repository } = await openDemo();

  await settleChat(app, 'TEST-436');

  const paused = (await app.conversations.snapshot('TEST-436')).ticket;

  expect([paused.stage, paused.status]).toEqual(['branch', 'approval']);

  await seedPlanning(app, repository, Date.now());
  await shareChamberMockup(app.conversations);
  await settleChat(app, 'TEST-436');

  const { messages, ticket } = await app.conversations.snapshot('TEST-436');

  expect(messages.filter((message) => message.role === 'tool' && message.error)).toEqual([]);
  expect(messages.at(-1)).toMatchObject({ role: 'assistant' });
  expect(messages.at(-1)?.text).toStartWith('Got the mockup.');
  expect([ticket.stage, ticket.status]).toEqual(['branch', 'approval']);
}, 20_000);
