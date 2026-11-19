import type { UserConfig } from 'vite';

// Lightning CSS expands the breakpoint names in @visor/ui's media.css, which no browser reads yet.
// Empty targets leave lowering to the minifier alone: with targets here too, the build lowered some
// rules twice.
export const cssOptions: UserConfig['css'] = {
  transformer: 'lightningcss',
  lightningcss: { targets: {}, drafts: { customMedia: true } },
};
