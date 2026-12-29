import { afterEach, expect, it, setSystemTime } from 'bun:test';

import * as z from 'zod';

import { createGithubPanel } from '~/server/github/panel';
import { createJiraPanel } from '~/server/jira/panel';
import { parsePatch } from '~/web/diff/parse-patch';

import { DEMO_JIRA_BOARD } from '../jira-boards';
import { createDemoJira } from '../jira/jira';
import { LARGE_PULL, OVERSIZE_PULL } from '../large-pulls/large-pulls';
import { demoScenarios } from '../script';
import { createDemoGh } from './gh';

afterEach(() => {
  setSystemTime();
});

it('has the Jira issue for every scripted ticket and the pull request each one opens', async () => {
  const jira = createJiraPanel(createDemoJira().rest, async () => DEMO_JIRA_BOARD);
  const github = createGithubPanel(createDemoGh());
  const scenarios = demoScenarios('http://site.test');

  const opened = scenarios.flatMap(({ steps }) =>
    (steps?.publish ?? []).flatMap(({ call }) => {
      const { target } = z.object({ target: z.string() }).parse(call([]).arguments);

      return /\/pull\/(\d+)$/.exec(target)?.[1] ?? [];
    }),
  );

  expect(opened.length).toBeGreaterThan(0);

  for (const { key, summary } of scenarios) {
    expect((await jira.issue(key)).summary).toBe(summary);
  }

  for (const number of opened) {
    expect(
      (await github.readPull({ repository: 'aperture/test-chambers', number: Number(number) })).pull
        .number,
    ).toBe(Number(number));
  }
});

it('finds a pull request by its number or the words of its title, once it is open', async () => {
  const openedPulls = new Map<number, string>();
  const github = createGithubPanel(createDemoGh(0, { openedPulls }));

  const found = async (words: string) =>
    (await github.searchPulls(words)).map(({ number }) => number);

  expect(await found('124')).toEqual([124]);
  expect(await found('One-page')).toEqual([104]);
  expect(await found('135')).toEqual([]);

  openedPulls.set(135, new Date().toISOString());
  expect(await found('135')).toEqual([135]);
});

it("lists a ticket's pull request on the ticket, once it is open", async () => {
  const github = createGithubPanel(createDemoGh());

  expect(await github.readTicketPulls('TEST-436')).toEqual([]);

  const opened = createGithubPanel(
    createDemoGh(0, { openedPulls: new Map([[135, new Date().toISOString()]]) }),
  );

  expect((await opened.readTicketPulls('TEST-436')).map(({ number }) => number)).toEqual([135]);
});

it('dates everything on a pull request from when the agent opened it', async () => {
  const opened = new Date().toISOString();
  const github = createGithubPanel(createDemoGh(0, { openedPulls: new Map([[135, opened]]) }));

  const { pull, comments, threads } = await github.readPull({
    repository: 'aperture/test-chambers',
    number: 135,
  });

  const said = [...comments, ...threads.flatMap((thread) => thread.comments)];

  expect(pull.updatedAt).toBe(opened);
  expect(said.map(({ createdAt }) => createdAt)).toEqual([opened, opened, opened]);
});

it('has a pull request at the size of diff GitHub still sends, and one past it', async () => {
  const github = createGithubPanel(createDemoGh());

  for (const number of [LARGE_PULL, OVERSIZE_PULL]) {
    const { pull, threads } = await github.readPull({
      repository: 'aperture/test-chambers',
      number,
    });

    const { patch } = await github.readPullDiff({ repository: 'aperture/test-chambers', number });
    const files = parsePatch(patch);
    const shown = new Map(files.map((file) => [file.name, file]));

    expect(files).toHaveLength(300);
    expect(threads).toHaveLength(80);
    expect(threads.every(({ path }) => shown.has(path))).toBe(true);
    expect(patch.split('\n').length > 20_000).toBe(number === OVERSIZE_PULL);
    expect(
      files.flatMap(({ hunks }) => hunks).reduce((sum, hunk) => sum + hunk.additionLines, 0),
    ).toBe(pull.additions);
  }
});

it('merges a pull request that is approved with its checks green', async () => {
  const github = createGithubPanel(createDemoGh());
  const { merge } = await github.readPull({ repository: 'aperture/test-chambers', number: 124 });

  expect(merge).toMatchObject({
    methods: ['MERGE', 'SQUASH'],
    preferred: 'SQUASH',
    status: 'clean',
  });
  expect(
    await github.merge(
      { repository: 'aperture/test-chambers', number: 124 },
      {
        method: 'SQUASH',
        head: merge?.head ?? '',
      },
    ),
  ).toEqual({ status: 'merged' });
  expect(
    (await github.readPull({ repository: 'aperture/test-chambers', number: 124 })).pull.state,
  ).toBe('merged');
});

it('remembers which files of a pull request were viewed', async () => {
  const github = createGithubPanel(createDemoGh());

  const viewed = async () =>
    (await github.readViewedFiles({ repository: 'aperture/test-chambers', number: 124 })).paths;

  await github.setViewedFile(
    { repository: 'aperture/test-chambers', number: 124 },
    'src/board.ts',
    true,
  );
  expect(await viewed()).toEqual(['src/board.ts']);

  await github.setViewedFile(
    { repository: 'aperture/test-chambers', number: 124 },
    'src/board.ts',
    false,
  );
  expect(await viewed()).toEqual([]);
});

it('keeps what happens to its pull requests to itself', async () => {
  const repository = 'aperture/test-chambers';

  setSystemTime(new Date());

  const gh = createDemoGh(0, { needsStory: true });
  const other = createDemoGh();

  const seen = async (demo: typeof gh) => {
    const github = createGithubPanel(demo);

    return Promise.all([
      github.readPulls(),
      github.readPull({ repository, number: 121 }),
      github.readPull({ repository, number: 124 }),
      demo(['run', 'list', '--repo', repository]),
    ]);
  };

  const before = [await seen(gh), await seen(other)];
  const github = createGithubPanel(gh);
  const { merge } = await github.readPull({ repository, number: 124 });

  await github.merge({ repository, number: 124 }, { method: 'SQUASH', head: merge?.head ?? '' });
  await github.rerunRun(repository, 9001, { mode: 'failed' });
  await gh(['api', '--method', 'POST', `repos/${repository}/issues/121/labels`], {
    input: JSON.stringify({ labels: ['performance'] }),
  });
  await gh(['api', '--method', 'PATCH', `repos/${repository}/pulls/121`], {
    input: JSON.stringify({ body: 'The cube has its size back.' }),
  });

  const [mine, others] = [await seen(gh), await seen(other)];

  expect(mine).not.toEqual(before[0]);
  expect(others).toEqual(before[1]);
});
