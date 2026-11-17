import type { LinkView } from '@visor/shared/link';

/** This instance linked with three others: one with the repository, one that clones, one away. */
export const linkedView: LinkView = {
  linked: true,
  self: 'https://here.example.test',
  master: 'https://here.example.test',
  members: [
    { url: 'https://here.example.test', name: 'MacBook' },
    { url: 'https://studio.example.test', name: 'Studio', color: '#73c991' },
    { url: 'https://tower.example.test', name: 'Tower' },
    { url: 'https://glados.example.test', name: 'GLaDOS' },
  ],
  sync: { todos: false, calendar: false },
};

/** What each linked instance has of the project's repository, as the link route answers. */
export const repositoryAnswer = {
  repository: 'github.com/acme/chambers',
  instances: [
    {
      url: 'https://studio.example.test',
      name: 'Studio',
      online: true,
      repository: 'has',
      canClone: false,
    },
    {
      url: 'https://tower.example.test',
      name: 'Tower',
      online: true,
      repository: 'missing',
      canClone: true,
    },
    {
      url: 'https://glados.example.test',
      name: 'GLaDOS',
      online: false,
      repository: 'unknown',
      canClone: false,
    },
  ],
};

/** Answers the link view and what each instance has of a project's repository. */
export const answerInstances = (request: Request) => {
  const path = new URL(request.url).pathname;

  if (path === '/api/link') return Response.json(linkedView);

  if (path === '/api/link/repository') return Response.json(repositoryAnswer);

  return undefined;
};
