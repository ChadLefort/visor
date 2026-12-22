import { expect, it } from 'bun:test';

import { fileUrisHere, fileUrisInVm, inVm, isInVm, pathInVm } from './in-vm';

it('names a directory of a VM’s copy apart from this computer’s, and takes the name apart', () => {
  const here = inVm('/work/shop');

  expect(isInVm(here)).toBe(true);
  expect(isInVm('/work/shop')).toBe(false);
  expect(inVm(here)).toBe(here);
  expect(pathInVm(here)).toBe('/work/shop');
  expect(pathInVm('/work/shop')).toBe('/work/shop');
});

it('names a language server’s files the same way', () => {
  const there = '{"uri":"file:///work/shop/a.ts"}';
  const here = fileUrisHere(there);

  expect(here).toContain(`file://${inVm('/work/shop')}/a.ts`);
  expect(fileUrisHere(here)).toBe(here);
  expect(fileUrisInVm(here)).toBe(there);
});
