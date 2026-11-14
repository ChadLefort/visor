import { expect, test } from 'bun:test';

import { isGithubUrl } from './links';

test.each([
  'https://github.com',
  'https://github.com/example/repo',
  'https://github.com/example/repo/pull/42',
  'https://github.com/example/repo/actions/runs/7/job/9',
  'https://GITHUB.com/example/repo?tab=readme#readme',
])('recognizes a GitHub destination: %s', (url) => {
  expect(isGithubUrl(url)).toBe(true);
});

test.each([
  '',
  'not a URL',
  '/github/example/repo/pull/42',
  'https://github.com.example.org/repo',
  'https://github.com@example.org/repo',
  'https://example.org/github.com',
  'https://ci.example.org/job/9',
  'http://github.com/example/repo',
  'javascript:alert("github.com")',
])('does not brand another destination: %s', (url) => {
  expect(isGithubUrl(url)).toBe(false);
});
