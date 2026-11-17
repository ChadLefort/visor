import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { InstanceSchema, instanceShortName, InstanceShortNameSchema } from './instances';

test("a short name is the name's last word when it's short enough, else its first letters", () => {
  expect(instanceShortName({ name: 'Mac M3' })).toBe('M3');
  expect(instanceShortName({ name: 'Mac M1' })).toBe('M1');
  expect(instanceShortName({ name: 'Cake' })).toBe('Cake');
  expect(instanceShortName({ name: 'Tower' })).toBe('Tower');
  expect(instanceShortName({ name: 'Living room server' })).toBe('Livin');
  expect(instanceShortName({ name: 'Workstation' })).toBe('Works');
  expect(instanceShortName({ name: '  Mac   Studio  ' })).toBe('MacSt');
  expect(instanceShortName({ name: 'Büro Ünterhaltung' })).toBe('BüroÜ');
});

test('a short name the owner set wins over the name', () => {
  expect(instanceShortName({ name: 'Mac M3', shortName: 'Desk' })).toBe('Desk');
});

test('a short name is 1 to 5 letters, digits or plain symbols', () => {
  for (const good of ['M3', 'Cake', 'Pi-5', 'a.b+c', 'Büro', 'C#', 'R&D'])
    expect(z.safeParse(InstanceShortNameSchema, good).success).toBe(true);

  for (const bad of ['', 'Tower1', ' M3', 'M3 ', 'M 3', 'M3!', '<b>', 'a\nb'])
    expect(z.safeParse(InstanceShortNameSchema, bad).success).toBe(false);
});

test('an instance may carry a short name, and one without still reads', () => {
  const url = 'https://cake.example.com';

  expect(z.safeParse(InstanceSchema, { name: 'Cake', url }).success).toBe(true);
  expect(z.safeParse(InstanceSchema, { name: 'Cake', url, shortName: 'Ck' }).success).toBe(true);
  expect(z.safeParse(InstanceSchema, { name: 'Cake', url, shortName: 'Cakes!' }).success).toBe(
    false,
  );
});
