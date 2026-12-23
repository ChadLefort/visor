import { expect, test } from 'bun:test';

import { vmAddress } from '../link/vm-address';
import { todoInstanceChoices } from './start-words';

const verdict = { status: 'Has the repository', pickable: true };

const choice = (url: string) => ({ url, online: true, ...verdict, todo: verdict });

test('a todo is offered the linked machines, and no VM of theirs or this one’s', () => {
  const tower = 'https://tower.example.test';

  const offered = todoInstanceChoices([
    choice(tower),
    choice(vmAddress({ folder: '/work/shop', machine: tower })),
    choice(vmAddress({ folder: '/work/shop', machine: '' })),
  ]);

  expect(offered.map(({ url }) => url)).toEqual([tower]);
});
