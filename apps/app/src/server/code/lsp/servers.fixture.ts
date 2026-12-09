import { languageServer } from './servers';

/** The real servers, but never Copilot, which would sign in and call GitHub. */
export const withoutCopilot = (language: string) => languageServer(language, () => undefined);
