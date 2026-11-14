import { preloadable } from '@visor/ui/preloadable';

/** The sign-in page, whose form library a signed-in window never loads. */
export const SignIn = preloadable(() => import('./Login').then((module) => module.Login));
