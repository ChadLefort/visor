import { expect, it } from 'bun:test';

import { pullLabel } from './pull-label';

const pull = (owner: string, repo: string, number: number) => ({
  number,
  url: `https://github.com/${owner}/${repo}/pull/${number}`,
});

it('labels each by repository and number, naming the owner only when two repositories share a name', () => {
  const site = pull('example', 'site', 3);
  const fork = pull('other', 'site', 4);
  const functions = pull('example', 'functions', 9);

  expect(pullLabel(site)).toBe('site#3');
  expect(pullLabel(site, [site, functions])).toBe('site#3');
  expect(pullLabel(site, [site, fork])).toBe('example/site#3');
  expect(pullLabel({ number: 5, url: 'not a url' })).toBe('#5');
});
