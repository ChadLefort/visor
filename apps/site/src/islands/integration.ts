import type { AstroIntegration } from 'astro';

declare module 'astro' {
  interface AstroClientDirectives {
    'client:painted'?: boolean;
  }
}

export const paintedIslands: AstroIntegration = {
  name: 'painted-islands',
  hooks: {
    'astro:config:setup': ({ addClientDirective }) => {
      addClientDirective({ name: 'painted', entrypoint: new URL('painted.ts', import.meta.url) });
    },
  },
};
