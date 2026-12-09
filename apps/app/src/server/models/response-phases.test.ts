import { expect, it } from 'bun:test';

import { createModels } from '@earendil-works/pi-ai/models';
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxThinking,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux';

import { logResponsePhases } from './response-phases';

type Phases = Parameters<NonNullable<Parameters<typeof logResponsePhases>[1]>['report']>[0];

// A clock that moves 10 ms each time it's read, so every phase has a length to report.
const ticking = () => {
  let now = 0;

  return () => (now += 10);
};

const respond = async (content: Parameters<typeof fauxAssistantMessage>[0], stop = true) => {
  const faux = fauxProvider({ tokensPerSecond: 0 });
  const models = createModels();
  const reports: Phases[] = [];

  models.setProvider(faux.provider);
  faux.setResponses([fauxAssistantMessage(content, stop ? {} : { stopReason: 'toolUse' })]);

  const timed = logResponsePhases(models, {
    now: ticking(),
    report: (phases) => reports.push(phases),
  });

  const stream = timed.streamSimple(faux.getModel(), { messages: [] });
  const types: string[] = [];

  for await (const event of stream) types.push(event.type);

  return { reports, types, result: await stream.result() };
};

it('passes every event through and reports the phases once, as numbers', async () => {
  const { reports, types, result } = await respond([
    fauxThinking('Weighing it.'),
    fauxText('The cake is a lie, and the cube knows it.'),
  ]);

  expect(types.at(0)).toBe('start');
  expect(types.at(-1)).toBe('done');
  expect(types).toContain('thinking_delta');
  expect(result.stopReason).toBe('stop');
  expect(reports).toHaveLength(1);

  const [phases] = reports;

  expect(phases?.outcome).toBe('stop');
  expect(phases?.waitingMs).toBeGreaterThan(0);
  expect(phases?.thinkingMs).toBeGreaterThan(0);
  expect(phases?.firstTextMs).toBe((phases?.waitingMs ?? 0) + (phases?.thinkingMs ?? 0));
  expect(phases?.textDeltas).toBeGreaterThan(0);
  expect(phases?.largestDeltaChars).toBeGreaterThan(0);
  expect(phases?.totalMs).toBeGreaterThan(phases?.firstTextMs ?? 0);
  expect(JSON.stringify(phases)).not.toContain('cake');
});

it('reports a response with no thinking or text, like a lone tool call', async () => {
  const { reports } = await respond([fauxToolCall('read', { path: 'cake.md' })], false);

  expect(reports).toEqual([
    expect.objectContaining({
      outcome: 'toolUse',
      thinkingMs: 0,
      textMs: 0,
      textDeltas: 0,
      largestDeltaChars: 0,
    }),
  ]);
  expect(reports[0]?.firstTextMs).toBeUndefined();
});
