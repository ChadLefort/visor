import { preloadable } from '@visor/ui/preloadable';

export const SignIn = preloadable(() => import('./Login').then((module) => module.Login));
