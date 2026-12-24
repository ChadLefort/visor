import { GITHUB } from '@visor/shared/site';

export const REPOSITORY = new URL(GITHUB).pathname.slice(1);
