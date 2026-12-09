import { expect, test } from 'bun:test';

import type { Message } from '../chats/transcript';
import { voiceRoles } from './voice-roles';
import fixtures from './voice-roles.fixtures.json';

type Case = {
  name: string;
  settled: boolean;
  messages: Message[];
  roles: [string, 'reply' | 'listen'][];
};

for (const { name, settled, messages, roles } of fixtures.cases as Case[]) {
  test(name, () => {
    expect([...voiceRoles(messages, settled)]).toEqual(roles);
  });
}
