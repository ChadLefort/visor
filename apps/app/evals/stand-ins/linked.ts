import { LINK_NOW_PATH, LINK_REPOSITORY_PATH } from '@visor/shared/link/link';

import { savedLinks } from '~/server/link/link-state.fixture';

const HERE = { url: 'https://visor-laptop.example.test', name: 'Laptop' };
const CAKE = { url: 'https://visor-cake.example.test', name: 'cake' };

const ANSWERS: Record<string, unknown> = {
  [LINK_NOW_PATH]: { items: [] },
  [LINK_REPOSITORY_PATH]: { has: true, canClone: false },
};

const addressOf = (input: RequestInfo | URL) =>
  new URL(input instanceof Request ? input.url : input);

export const linkToCake = () => {
  const answer = async (input: RequestInfo | URL) =>
    Response.json(ANSWERS[addressOf(input).pathname] ?? {});

  return {
    secrets: { link: savedLinks([HERE, CAKE]).row(HERE.url) },
    linkFetch: Object.assign(answer, { preconnect: fetch.preconnect }),
  };
};
