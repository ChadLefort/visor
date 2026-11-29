import { expect, it } from 'bun:test';

import { githubLink, repositoryLink } from '@visor/shared/ci/external-links';

import { jiraBrowseLink } from './external-links';

const repo = 'example/fixture';
const prUrl = `https://github.com/${repo}/pull/42`;

it('accepts only matching GitHub PR, run and job identities', () => {
  expect(githubLink(prUrl, repo, { pr: 42 })).toEqual({ state: 'available', url: prUrl });
  expect(
    githubLink('https://github.com/example/fixture/actions/runs/7', repo, { run: 7 }).state,
  ).toBe('available');
  expect(
    githubLink('https://github.com/example/fixture/actions/runs/7/job/9', repo, {
      run: 7,
      job: 9,
    }).state,
  ).toBe('available');
  expect(repositoryLink(repo)).toEqual({
    state: 'available',
    url: 'https://github.com/example/fixture',
  });
  expect(repositoryLink('../fixture').state).toBe('unavailable');

  for (const url of [
    undefined,
    'javascript:alert(1)',
    prUrl.replace('https:', 'http:'),
    prUrl.replace('github.com', 'github.com.evil.test'),
    prUrl.replace('/fixture/', '/other/'),
    prUrl.replace('/42', '/43'),
    `${prUrl}?token=x`,
    `${prUrl}#x`,
    `${prUrl}?`,
    `${prUrl}#`,
    prUrl.replace('github.com', 'user:password@github.com'),
    prUrl.replace('github.com', '@github.com'),
    prUrl.replace('/pull/', '/foo/../pull/'),
    `${prUrl}\n`,
    prUrl.replace('/pull', String.raw`\pull`),
  ]) {
    expect(githubLink(url, repo, { pr: 42 }).state).toBe('unavailable');
  }

  expect(githubLink(prUrl, repo, { pr: Infinity }).state).toBe('unavailable');
  expect(githubLink(prUrl, repo, { pr: 0 }).state).toBe('unavailable');
  expect(
    githubLink('https://github.com/example/fixture/actions/runs/8/job/9', repo, {
      run: 7,
      job: 9,
    }).state,
  ).toBe('unavailable');
});

it('uses an issue browse URL or its trusted self origin, never a guessed Jira tenant', () => {
  expect(
    jiraBrowseLink('PROJ-12', { key: 'PROJ-12', url: 'https://jira.example.test/browse/PROJ-12' }),
  ).toEqual({ state: 'available', url: 'https://jira.example.test/browse/PROJ-12' });
  expect(
    jiraBrowseLink('PROJ-12', {
      key: 'PROJ-12',
      self: 'https://jira.example.test/rest/api/2/issue/12345',
    }),
  ).toEqual({ state: 'available', url: 'https://jira.example.test/browse/PROJ-12' });
  expect(jiraBrowseLink('PROJ-12', { key: 'PROJ-12' }, 'https://jira.example.test')).toEqual({
    state: 'available',
    url: 'https://jira.example.test/browse/PROJ-12',
  });
  expect(jiraBrowseLink('PROJ-12', { key: 'PROJ-12' }).state).toBe('unavailable');
  expect(jiraBrowseLink('PROJ-12', { key: 'PROJ-13' }, 'https://jira.example.test').state).toBe(
    'unavailable',
  );

  for (const value of [
    'http://jira.example.test',
    'https://user:secret@jira.example.test',
    'https://jira.example.test?token=bad',
    'https://jira.example.test#frag',
    'javascript:alert(1)',
  ]) {
    expect(jiraBrowseLink('PROJ-12', { key: 'PROJ-12' }, value).state).toBe('unavailable');
  }

  for (const value of [
    'https://jira.example.test/browse/PROJ-13',
    'https://jira.example.test/browse/PROJ-12?x=y',
    'https://jira.example.test/browse/PROJ-12#x',
  ]) {
    expect(
      jiraBrowseLink('PROJ-12', { key: 'PROJ-12', url: value }, 'https://fallback.example.test')
        .state,
    ).toBe('unavailable');
  }

  expect(
    jiraBrowseLink('PROJ-12', {
      key: 'PROJ-12',
      self: 'https://jira.example.test/rest/api/3/issue/PROJ-13',
    }).state,
  ).toBe('unavailable');
  expect(
    jiraBrowseLink('PROJ-12', { key: 'PROJ-12', self: 'https://jira.example.test/arbitrary' })
      .state,
  ).toBe('unavailable');
});
