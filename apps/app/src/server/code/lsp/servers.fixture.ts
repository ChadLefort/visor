import { languageServer } from './servers';

/** The real servers, but never Copilot, which would sign in and call GitHub. */
export const withoutCopilot = async (language: string) =>
  language === 'copilot' ? undefined : languageServer(language);
