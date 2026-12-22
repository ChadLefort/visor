import type { LinkView } from '@visor/shared/link/link';
import type { InstanceAnswer } from '@visor/shared/workflow/orchestration';

import { withVerdicts } from '~/server/orchestration/instance-verdicts';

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

const answers: InstanceAnswer[] = [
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
];

const REPOSITORY = 'github.com/acme/chambers';

export const repositoryReply = (instances: readonly InstanceAnswer[] = answers) => ({
  repository: REPOSITORY,
  instances: instances.map((item) => withVerdicts(item, REPOSITORY)),
});

export const answeredBy = (url: string, answer: Partial<InstanceAnswer>) =>
  repositoryReply(answers.map((item) => (item.url === url ? { ...item, ...answer } : item)));

export const answerInstances = (request: Request) => {
  const path = new URL(request.url).pathname;

  if (path === '/api/link') return Response.json(linkedView);

  if (path === '/api/link/repository') return Response.json(repositoryReply());

  return undefined;
};
