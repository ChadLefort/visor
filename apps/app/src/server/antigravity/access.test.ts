import { expect, it } from 'bun:test';

import { offerTurn } from './access';

const tx = (agent: Record<string, unknown>) => ({ doc: async () => agent }) as never;

it('offers the turn to a chat on Antigravity and takes it back when the chat moves to another model', async () => {
  const agent: { modelTools?: unknown } = {};

  await offerTurn(tx(agent), 'chat' as never, 'antigravity');

  expect(agent.modelTools).toEqual({ add: ['antigravity'] });

  await offerTurn(tx(agent), 'chat' as never, 'antigravity');

  expect(agent.modelTools).toEqual({ add: ['antigravity'] });

  await offerTurn(tx(agent), 'chat' as never, 'openai');

  expect(agent.modelTools).toBeUndefined();
});

it('leaves the tools another feature offered alone', async () => {
  const agent: { modelTools?: unknown } = {
    modelTools: { add: ['nothing_to_add'], remove: ['bash'] },
  };

  await offerTurn(tx(agent), 'chat' as never, 'antigravity');
  await offerTurn(tx(agent), 'chat' as never, 'openai');

  expect(agent.modelTools).toEqual({ add: ['nothing_to_add'], remove: ['bash'] });
});
