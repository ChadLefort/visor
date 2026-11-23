import { afterAll, beforeAll, expect, test } from 'bun:test';

import { captureGitFixtures, GIT_FIXTURES } from './git-fixtures';

const IDENTITY = {
  GIT_AUTHOR_NAME: 'Chell Johnson',
  GIT_AUTHOR_EMAIL: 'chell.johnson@aperture.example',
  GIT_AUTHOR_DATE: '2026-11-22T16:00:00Z',
  GIT_COMMITTER_NAME: 'Chell Johnson',
  GIT_COMMITTER_EMAIL: 'chell.johnson@aperture.example',
  GIT_COMMITTER_DATE: '2026-11-22T16:00:00Z',
};

beforeAll(() => {
  Object.assign(process.env, IDENTITY);
});

afterAll(() => {
  for (const name of Object.keys(IDENTITY)) delete process.env[name];
});

// The web's and the iPhone app's tests draw from this file, so it has to be what the server says.
test("the shared Git fixtures are the Git panel's answers on the demo repository", async () => {
  expect(await captureGitFixtures()).toEqual(await Bun.file(GIT_FIXTURES).json());
}, 60_000);
