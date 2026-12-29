import { parsePullUrl } from '@visor/shared/github/github';
import { lenient, LooseFlagSchema, looseList, LooseTextSchema } from '@visor/shared/wire';
import type * as z from 'zod/mini';

import type { GhCommand } from '~/server/github/commands';
import { GITHUB_READ_FAILED } from '~/server/github/failures';
import { GithubError, githubError, graphql } from '~/server/github/panel-reads';

const FIELDS = 'url state title body baseRefName isCrossRepository';

const PullSchema = lenient({
  url: LooseTextSchema,
  state: LooseTextSchema,
  title: LooseTextSchema,
  body: LooseTextSchema,
  baseRefName: LooseTextSchema,
  isCrossRepository: LooseFlagSchema,
});

const FoundSchema = lenient({
  repository: lenient({
    pullRequest: PullSchema,
    pullRequests: lenient({ nodes: looseList(PullSchema) }),
  }),
});

type Found = z.output<typeof PullSchema>;

const CreatedSchema = lenient({ html_url: LooseTextSchema });

const requirePull = (repository: string, url: string) => {
  const pull = parsePullUrl(url);

  if (!pull || `${pull.owner}/${pull.repo}`.toLowerCase() !== repository) {
    throw new GithubError(GITHUB_READ_FAILED);
  }

  return pull;
};

export const pullsOf = (command: GhCommand, repository: string) => {
  const [owner = '', name = ''] = repository.split('/');

  const change = async (method: 'POST' | 'PATCH', path: string, body: object) => {
    try {
      return JSON.parse(
        await command(
          ['api', '--method', method, `repos/${repository}/pulls${path}`, '--input', '-'],
          { input: JSON.stringify(body) },
        ),
      ) as unknown;
    } catch (error) {
      throw githubError(error, { change: true });
    }
  };

  return {
    at: async (url: string) => {
      const { number } = requirePull(repository, url);

      const { pullRequest } = (
        await graphql(
          command,
          FoundSchema,
          `query($owner: String!, $name: String!, $number: Int!) {
            repository(owner: $owner, name: $name) { pullRequest(number: $number) { ${FIELDS} } }
          }`,
          { owner, name, number: Number(number) },
        )
      ).repository;

      requirePull(repository, pullRequest.url);

      return pullRequest;
    },
    openFor: async (branch: string) => {
      const { nodes } = (
        await graphql(
          command,
          FoundSchema,
          `query($owner: String!, $name: String!, $branch: String!) {
            repository(owner: $owner, name: $name) {
              pullRequests(headRefName: $branch, states: OPEN, first: 20) { nodes { ${FIELDS} } }
            }
          }`,
          { owner, name, branch },
        )
      ).repository.pullRequests;

      const found = nodes.find((pull) => !pull.isCrossRepository);

      if (found) requirePull(repository, found.url);

      return found;
    },
    open: async (input: {
      title: string;
      body: string;
      head: string;
      base: string;
      draft: boolean;
    }) => {
      const { html_url: url } = CreatedSchema.parse(await change('POST', '', input));

      requirePull(repository, url);

      return url;
    },
    update: async (
      pull: Found,
      {
        title,
        body,
        base,
      }: { title: string; body?: string | undefined; base?: string | undefined },
    ) => {
      const changes = {
        ...(title === pull.title ? {} : { title }),
        ...(body === undefined || body === pull.body ? {} : { body }),
        ...(base === undefined || base === pull.baseRefName ? {} : { base }),
      };

      if (Object.keys(changes).length) {
        await change('PATCH', `/${requirePull(repository, pull.url).number}`, changes);
      }

      return pull.url;
    },
  };
};
